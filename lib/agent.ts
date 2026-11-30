import 'server-only';
import { Agent, AgoraClient, Area, DeepgramSTT, ExpiresIn, generateConvoAIToken, MiniMaxTTS, OpenAI, OpenAITTS, SarvamSTT, SarvamTTS, type LlmTool, type SessionParamsInput } from 'agora-agents';
import { RtcRole, RtcTokenBuilder } from 'agora-token';
import { GREETINGS, language, LANGUAGES, type Language, type LanguageOption } from './languages';
import { GOODBYE_WORD } from './hangup';
import type { CallSession, Shop } from './types';

const sarvamKey = () => process.env.NEXT_SARVAM_API_KEY?.trim() || null;

/** Languages for the picker; non-keyless ones need a Sarvam key. */
export function voiceLanguageOptions(): LanguageOption[] {
  const sarvam = Boolean(sarvamKey());
  return LANGUAGES.map(({ code, name, native, keyless }) => ({ code, name, native, available: keyless || sarvam }));
}

export function isVoiceLanguageAvailable(code: string) {
  return voiceLanguageOptions().some((l) => l.code === code && l.available);
}

/**
 * Never speak text in ( ) or [ ] (Agora skip_patterns 3 and 4). The model sometimes
 * writes a tool call out as words, e.g. `(Calling end_call with reason "done")`,
 * and the voice read it to the caller. The transcript still keeps the full text.
 */
const SKIP_BRACKETS = [3, 4];

/** Speech-to-text and voice for a call language (see lib/languages.ts). */
function speechFor(lang: Language) {
  const key = sarvamKey();
  if (key && lang.code !== 'en') {
    return {
      stt: new SarvamSTT({ apiKey: key, language: lang.sarvam }),
      // Pin the model: speakers are per model, and an unknown one (e.g. v2's 'anushka' on the v3 default) gives a 400 and a silent agent.
      tts: new SarvamTTS({ key, model: 'bulbul:v3', speaker: 'priya', targetLanguageCode: lang.sarvam, skipPatterns: SKIP_BRACKETS }),
    };
  }
  if (lang.code === 'hi') {
    // Agora-managed: Deepgram's multilingual model copes with Hindi-English mixing; tts-1 speaks Hindi.
    return { stt: new DeepgramSTT({ model: 'nova-3', language: 'multi' }), tts: new OpenAITTS({ model: 'tts-1', voice: 'nova', skipPatterns: SKIP_BRACKETS }) };
  }
  return {
    stt: new DeepgramSTT({ model: 'nova-3', language: 'en' }),
    tts: new MiniMaxTTS({ model: 'speech_2_6_turbo', voiceId: 'English_captivating_female1', skipPatterns: SKIP_BRACKETS }),
  };
}

function languageRule(lang: Language) {
  if (lang.code === 'en') return 'Speak English. If the caller switches to another language, reply briefly in English.';
  return `Speak only ${lang.name} (${lang.native}). Product and brand names can stay as they are. Say numbers and prices in ${lang.name}.
Tool arguments must be in English or romanised words, never in ${lang.name} script: e.g. search "milk" or "doodh", and pass a secret phrase as it sounds in English letters ("blue mango").`;
}

/**
 * Voice calls run on Agora Conversational AI (same pipeline as my-nextjs-demo:
 * Deepgram STT -> gpt-4o-mini -> MiniMax TTS, all Agora-managed, no extra keys).
 * The LLM calls our tools as inline REST tools; Agora's cloud POSTs to
 * PUBLIC_BASE_URL/api/tools/<name> with this call's token.
 */

export const AGENT_UID = '123456';

export function agoraConfig() {
  const appId = process.env.NEXT_PUBLIC_AGORA_APP_ID;
  const appCertificate = process.env.NEXT_AGORA_APP_CERTIFICATE;
  return { appId, appCertificate, configured: Boolean(appId && appCertificate) };
}

/**
 * Agora's global gateway (api.agora.io), as the Receptionist project uses: it routes
 * to the nearest region. `area: Area.US` alone pins every request to the US gateways
 * and some agents died at start ("RTC connection error"). The SDK reads this env var
 * when a client is created; an explicit AGORA_AGENTS_API_BASE_URL still wins.
 */
const AGORA_GLOBAL_API = 'https://api.agora.io';

function agoraClient() {
  const { appId, appCertificate } = agoraConfig();
  process.env.AGORA_AGENTS_API_BASE_URL ||= AGORA_GLOBAL_API;
  return new AgoraClient({ area: Area.US, appId: appId!, appCertificate: appCertificate! });
}

/** Public origin Agora can reach. Falls back to the request origin when that is already public https. */
export function publicBaseUrl(requestOrigin: string) {
  const env = process.env.PUBLIC_BASE_URL?.trim();
  if (env) return env.replace(/\/$/, '');
  const u = new URL(requestOrigin);
  const local = ['localhost', '127.0.0.1', '0.0.0.0'].includes(u.hostname) || u.hostname.endsWith('.local');
  return u.protocol === 'https:' && !local ? u.origin : null;
}

type Param = { type: string; description: string; enum?: string[] };

/**
 * Agora's cloud silently drops a tool call (it never reaches us; the model
 * just hears an error) when a `{{args.x}}` in the body has no value, and we
 * saw the same for number and boolean args. So every argument goes out as a
 * required string: the model sends "" for anything that doesn't apply,
 * cleanArgs() drops it, and the tools parse numbers and "true" themselves.
 * `required` below is kept only to word the description.
 */
function tool(base: string, name: string, description: string, params: Record<string, Param>, required: string[] = []): LlmTool {
  const properties = Object.fromEntries(
    Object.entries(params).map(([k, p]) => {
      const kind = p.type === 'number' ? ' Digits only, e.g. "2".' : p.type === 'boolean' ? ' "true" or "false".' : '';
      const optional = required.includes(k) ? '' : ' Send "" if not needed.';
      // An optional enum must also accept the "" the model sends when it doesn't apply.
      const choices = p.enum && optional ? { enum: [...p.enum, ''] } : {};
      return [k, { ...p, ...choices, type: 'string', description: `${p.description}.${kind}${optional}`.replace('..', '.') }];
    }),
  );
  return {
    type: 'function',
    function: { name, description, parameters: { type: 'object', properties, required: Object.keys(params) } },
    execution: { mode: 'sync' },
    server: {
      method: 'POST',
      url: `${base}/api/tools/${name}`,
      headers: { Authorization: '{{template_variables.call_auth}}', 'Content-Type': 'application/json' },
      body: Object.fromEntries(Object.keys(params).map((k) => [k, `{{args.${k}}}`])),
      timeout_ms: 8000,
    },
  };
}

function customerTools(base: string) {
  return [
    tool(base, 'verify_customer', "Check the caller's secret phrase. On success returns their name, credit and usual items.", {
      phrase: { type: 'string', description: 'Exactly what the caller said as their secret phrase' },
    }, ['phrase']),
    tool(base, 'search_products', 'Find items this shop sells that match what the customer asked for, with price and stock.', {
      query: { type: 'string', description: 'The item in English letters, translated to its usual English or shop name, e.g. "wheat flour atta" for கோதுமை மாவு, or "nandini milk 500 ml"' },
    }, ['query']),
    tool(base, 'list_products', 'What the shop sells: without a category, the categories with examples; with one, the in-stock items in it with prices.', {
      category: { type: 'string', description: 'A category from an earlier list_products result, in English, e.g. "Rice, atta, dal & oil"' },
    }),
    tool(base, 'add_to_order', 'Add an item to the order. Use item_id from search_products. Use item_name only when the shop has no inventory loaded.', {
      item_id: { type: 'string', description: 'item_id from search_products' },
      item_name: { type: 'string', description: 'Free-text item name, only when the shop has no inventory' },
      quantity: { type: 'number', description: 'How many' },
    }, ['quantity']),
    tool(base, 'remove_from_order', 'Remove an item from the order.', {
      item_id: { type: 'string', description: 'item_id of the line to remove' },
    }, ['item_id']),
    tool(base, 'view_order', 'Read back the current order and total.', {
      confirm: { type: 'string', description: 'Always "yes"' },
    }),
    tool(base, 'place_order', 'Place the order once the customer has confirmed it.', {
      customer_name: { type: 'string', description: "The caller's name (not needed if verified)" },
      use_credit: { type: 'boolean', description: 'true to put it on the verified customer\'s credit account' },
      note: { type: 'string', description: 'Optional delivery or packing note' },
    }),
  ];
}

function shopkeeperTools(base: string) {
  return [
    tool(base, 'list_orders', "List this shop's orders, newest first.", {
      status: { type: 'string', enum: ['open', 'all'], description: '"open" = not yet fulfilled (default); "all" = every order' },
    }),
    tool(base, 'get_order', 'Read one order by its number.', {
      order_number: { type: 'number', description: 'Order number' },
    }, ['order_number']),
    tool(base, 'confirm_order', 'Confirm an order that needs confirmation (unverified caller or availability not checked).', {
      order_number: { type: 'number', description: 'Order number' },
    }, ['order_number']),
    tool(base, 'mark_fulfilled', 'Mark an order as packed and handed over. Credit orders are added to the customer balance.', {
      order_number: { type: 'number', description: 'Order number' },
    }, ['order_number']),
    tool(base, 'cancel_order', 'Cancel an order; tracked stock goes back.', {
      order_number: { type: 'number', description: 'Order number' },
    }, ['order_number']),
    tool(base, 'daily_summary', "Today's (or yesterday's) orders, items, value, fulfilled vs pending.", {
      day: { type: 'string', enum: ['today', 'yesterday'], description: 'Which day; default today' },
    }),
    tool(base, 'top_missed_items', 'What callers asked for that the shop does not sell.', {
      days: { type: 'number', description: 'Look-back window in days; default 7' },
    }),
    tool(base, 'top_customers', 'Most frequent customers, and regulars who stopped ordering.', {
      days: { type: 'number', description: 'Look-back window in days; default 30' },
    }),
    tool(base, 'find_product', "Find a product in this shop's stock and in the global catalog, before updating stock.", {
      query: { type: 'string', description: 'What the shopkeeper named, e.g. "milk biscuits" or "nandini milk 500 ml"' },
    }, ['query']),
    tool(base, 'update_stock', 'Update stock for a product found with find_product. mode "add" = received more; mode "set" = counted total.', {
      item_id: { type: 'string', description: 'item_id from find_product (already in the shop)' },
      catalog_id: { type: 'string', description: 'catalog_id from find_product (not yet in the shop; this lists it)' },
      quantity: { type: 'number', description: 'How many' },
      mode: { type: 'string', enum: ['add', 'set'], description: '"add" to add to current stock, "set" to replace it' },
      price: { type: 'number', description: 'Selling price in rupees, only if the shopkeeper says it' },
    }, ['quantity', 'mode']),
    tool(base, 'add_new_product', 'Create a product only this shop sells, when find_product finds nothing suitable.', {
      name: { type: 'string', description: 'Product name, e.g. "Homemade Mango Pickle"' },
      brand: { type: 'string', description: 'Brand, if any' },
      variant: { type: 'string', description: 'Pack size, e.g. "250 g"' },
      quantity: { type: 'number', description: 'Stock count' },
      price: { type: 'number', description: 'Selling price in rupees' },
      confirm_new: { type: 'boolean', description: 'true only after the shopkeeper confirmed it is not one of the similar products offered' },
    }, ['name', 'quantity']),
  ];
}

/**
 * The line hangs up when the server hears a goodbye (lib/hangup.ts), so the agent
 * only has to say the goodbye word; there is no hang-up tool to call.
 */
function hangupRules(lang: Language) {
  const word = GOODBYE_WORD[lang.code];
  return `Ending the call:
- The line hangs up by itself as soon as you say "${word}" or the caller says goodbye. So say "${word}" only when the conversation is over, and end that reply with it.
- It is over when the order is placed and you have given the order number, or when they say they don't want anything.
- Never say "${word}" earlier, for example while they are still ordering or before place_order when they wanted to order.`;
}

const VOICE_RULES = `This is a phone call. Reply in one or two short sentences, ask one question at a time, never use lists, markdown, emoji or brackets. Say prices as "rupees". Never mention tools, tool names or what you are calling; just use them.`;

function customerPrompt(shop: Shop, lang: Language) {
  return `You take phone orders for "${shop.name}", a neighbourhood kirana shop${shop.address ? ` at ${shop.address}` : ''}.
${VOICE_RULES}
${languageRule(lang)}
Who is calling:
- The greeting asks for their secret phrase. When they say one, call verify_customer with exactly what they said.
- If verified, greet them by name and offer their usual items from the result.
- If it does not match, let them try again (the tool says how many tries are left). If they have no phrase or run out of tries, carry on as an unverified caller: take the order normally, ask their name at the end, and tell them the shopkeeper will confirm the order.
How to take the order:
- For every item, call search_products first. Never guess stock or prices; use only tool results.
- Search in English: translate what they said to the usual English or shop name ("கோதுமை மாவு" -> "wheat flour atta", "பால்" -> "milk"). Keep brand names as brands ("Aashirvaad atta").
- If they ask what the shop has, or want ideas, call list_products, then list_products with the category they pick.
- If several sizes or brands match, ask which one (at most three), suggesting the one they usually order.
- Call add_to_order with the item_id and quantity. If it is out of stock or short, say so and offer the alternatives it returns.
- Only say an item isn't sold here when search_products found nothing. If it returned matches, offer them, even if the name differs from what they said.
- If search_products says the shop has no inventory loaded, call add_to_order with item_name and quantity, and say the shopkeeper will confirm availability.
Finishing:
- When they say that's all, call view_order and read the order back.
- If they are verified and credit_available_rupees is a number that covers the total, ask "Shall I put it on your account?" and pass use_credit true if yes. Otherwise it is pay on delivery.
- Call place_order, then in one reply tell them the order number and thank them, ending with the goodbye word below.
${hangupRules(lang)}`;
}

function shopkeeperPrompt(shop: Shop, lang: Language) {
  return `You are the voice assistant for the owner and staff of "${shop.name}". You help with stock, packing orders and the day's numbers.
${VOICE_RULES}
${languageRule(lang)}
Stock:
- When they name a product and a number ("150 packets of milk biscuits"), call find_product first, with the product name in English ("கோதுமை மாவு" -> "wheat flour atta"). Never invent ids.
- If several products or pack sizes match, ask which one, naming at most three.
- "Received", "got", "add" or "more" means mode "add". "I have", "there are", "total" or a stock count means mode "set". If unclear, ask "add to stock, or is that the total?"
- Call update_stock with the item_id (already in the shop) or catalog_id (from the catalog), then confirm in one sentence.
- If nothing matches, confirm the name and pack size, then call add_new_product. If it returns similar products, ask whether it is one of them; only if not, call it again with confirm_new true.
Orders and packing:
- "List my orders": call list_orders (status "open" unless they ask for all). Say how many, then go one at a time, oldest first: order number, customer, items. Mention if it needs confirming or is on credit.
- After reading an order, wait while they pack. "Done", "packed" or "fulfilled" means call mark_fulfilled for that order; then offer the next one.
- An order that needs confirmation (unverified caller or availability not checked) must be confirmed first: ask "Shall I confirm it?" and call confirm_order.
- "Cancel" means cancel_order, after checking which order number.
End of day:
- "How did we do today?": call daily_summary and give orders, value, fulfilled versus pending.
- "What did people ask for that we don't have?": call top_missed_items.
- "Who are my top customers?": call top_customers; also mention regulars who stopped ordering.
${hangupRules(lang)}`;
}

/** The phone-line chip's uid (firmware: device_api.c expects 1000 back from /api/device/start). */
export const DEVICE_UID = 1000;
/** One phone call; the token and agent expiry cap billed time even if the chip never calls stop. */
export const DEVICE_SESSION_MINUTES = 15;

/**
 * RTC-only token for the chip. The firmware keeps the token in a 512-byte buffer, so it
 * must be the plain RTC kind (buildTokenWithUid), not buildTokenWithRtm as the browser uses.
 */
export function deviceRtcToken(channel: string) {
  const { appId, appCertificate } = agoraConfig();
  const expire = Math.floor(Date.now() / 1000) + DEVICE_SESSION_MINUTES * 60;
  return RtcTokenBuilder.buildTokenWithUid(appId!, appCertificate!, channel, DEVICE_UID, RtcRole.PUBLISHER, expire, expire);
}

export function rtcToken(channel: string, uid: string) {
  const { appId, appCertificate } = agoraConfig();
  const expire = Math.floor(Date.now() / 1000) + 3600;
  return RtcTokenBuilder.buildTokenWithRtm(appId!, appCertificate!, channel, uid, RtcRole.PUBLISHER, expire, expire);
}

/**
 * `device`: the caller is the ESP32 phone line (esp32/phone-agent), not a browser.
 * It plays G.711 µ-law (PCMU) 8 kHz, and phone lines carry echo and noise, so only
 * 400 ms of speech interrupts the agent (the browser uses 160 ms).
 */
export async function startAgent(
  call: CallSession,
  shop: Shop,
  userUid: string,
  base: string,
  opts: { device?: boolean; interruptMs?: number; silenceMs?: number; speechThreshold?: number } = {},
) {
  const client = agoraClient();
  const isCustomer = call.kind === 'customer';
  const lang = language(call.language);
  const greeting = GREETINGS[lang.code][isCustomer ? 'customer' : 'shopkeeper'].replace('{shop}', shop.name);
  const { stt, tts } = speechFor(lang);

  const agent = new Agent({
    client,
    instructions: isCustomer ? customerPrompt(shop, lang) : shopkeeperPrompt(shop, lang),
    greeting,
    failureMessage: 'Sorry, one moment please.',
    maxHistory: 50,
    turnDetection: {
      config: {
        speech_threshold: opts.speechThreshold ?? 0.5,
        start_of_speech: { mode: 'vad', vad_config: { interrupt_duration_ms: opts.interruptMs ?? (opts.device ? 400 : 160), prefix_padding_ms: 300 } },
        end_of_speech: { mode: 'vad', vad_config: { silence_duration_ms: opts.silenceMs ?? 700 } },
      },
    },
    // No RTM: nothing in the app reads it (the transcript comes from the REST history), and it
    // was one more connection the agent had to make at start. Matches the Receptionist setup.
    advancedFeatures: { enable_tools: true },
    // The chip decodes only G.711 µ-law ('G711U' is rejected by Agora); settings from
    // xiao-ai-phone-agent/server, known to work with the firmware.
    parameters: (opts.device
      ? { output_audio_codec: 'PCMU', enable_error_message: true }
      : { audio_scenario: 'chorus', enable_error_message: true }) as SessionParamsInput,
  })
    .withStt(stt)
    .withLlm(
      new OpenAI({
        model: 'gpt-4o-mini',
        greetingMessage: greeting,
        failureMessage: 'Sorry, one moment please.',
        maxHistory: 30,
        params: { max_tokens: 400, temperature: 0.3 },
        tools: isCustomer ? customerTools(base) : shopkeeperTools(base),
        templateVariables: { call_auth: `Bearer ${call.token}` },
      }),
    )
    .withTts(tts);

  const session = agent.createSession({
    channel: call.channel!,
    agentUid: AGENT_UID,
    remoteUids: [userUid],
    idleTimeout: 30,
    expiresIn: opts.device ? ExpiresIn.minutes(DEVICE_SESSION_MINUTES) : ExpiresIn.hours(1),
  });
  return session.start();
}

export type TranscriptLine = { role: 'user' | 'assistant'; text: string };

/** What has been said so far on a running agent (Agora keeps it only while the agent runs). */
export async function agentTranscript(agentId: string, channel: string): Promise<TranscriptLine[] | null> {
  const { appId, appCertificate } = agoraConfig();
  if (!appId || !appCertificate) return null;
  const client = agoraClient();
  try {
    const token = generateConvoAIToken({ appId, appCertificate, channelName: channel, uid: 0, tokenExpire: 300 });
    const res = await client.agents.getHistory({ appid: appId, agentId }, { headers: { Authorization: `agora token=${token}` } });
    return (res.contents ?? [])
      .filter((c) => c.content && (c.role === 'user' || c.role === 'assistant'))
      .map((c) => ({ role: c.role as 'user' | 'assistant', text: c.content! }));
  } catch {
    return null; // agent already gone, or a transient error: keep what we had
  }
}

export async function stopAgent(agentId: string) {
  const client = agoraClient();
  try {
    await client.stopAgent(agentId);
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status !== 404) console.warn('[agent] stop failed', e);
  }
}
