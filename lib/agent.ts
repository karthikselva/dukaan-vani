import 'server-only';
import { Agent, AgoraClient, Area, DeepgramSTT, ExpiresIn, MiniMaxTTS, OpenAI, type LlmTool } from 'agora-agents';
import { RtcRole, RtcTokenBuilder } from 'agora-token';
import type { CallSession, Shop } from './types';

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

/** Public origin Agora can reach. Falls back to the request origin when that is already public https. */
export function publicBaseUrl(requestOrigin: string) {
  const env = process.env.PUBLIC_BASE_URL?.trim();
  if (env) return env.replace(/\/$/, '');
  const u = new URL(requestOrigin);
  const local = ['localhost', '127.0.0.1', '0.0.0.0'].includes(u.hostname) || u.hostname.endsWith('.local');
  return u.protocol === 'https:' && !local ? u.origin : null;
}

type Param = { type: string; description: string; enum?: string[] };

function tool(base: string, name: string, description: string, params: Record<string, Param>, required: string[] = []): LlmTool {
  return {
    type: 'function',
    function: { name, description, parameters: { type: 'object', properties: params, required } },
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
    tool(base, 'search_products', 'Find items this shop sells that match what the customer asked for, with price and stock.', {
      query: { type: 'string', description: 'What the customer asked for, e.g. "nandini milk 500 ml" or "haalu"' },
    }, ['query']),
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
      customer_name: { type: 'string', description: "The customer's name" },
      note: { type: 'string', description: 'Optional delivery or packing note' },
    }, ['customer_name']),
  ];
}

function shopkeeperTools(base: string) {
  return [
    tool(base, 'list_orders', "List this shop's orders, newest first.", {
      status: { type: 'string', enum: ['open', 'all'], description: '"open" = not yet fulfilled (default); "all" = every order' },
    }),
  ];
}

const VOICE_RULES = `This is a phone call. Reply in one or two short sentences, ask one question at a time, never use lists, markdown or emoji. Say prices as "rupees".`;

function customerPrompt(shop: Shop) {
  return `You take phone orders for "${shop.name}", a neighbourhood kirana shop${shop.address ? ` at ${shop.address}` : ''}.
${VOICE_RULES}
How to take the order:
- For every item the customer mentions, call search_products first. Never guess whether something is in stock or what it costs; use only tool results.
- If several sizes or brands match, ask which one, naming at most three.
- Call add_to_order with the item_id and quantity. If it says out of stock or not enough, tell the customer and offer the alternatives it returns.
- If an item isn't sold here, say so in a few words and move on.
- If search_products says the shop has no inventory loaded, call add_to_order with item_name and quantity, and say the shopkeeper will confirm availability.
- When the customer says that's all, call view_order and read the order back, ask for their name, then call place_order. Tell them their order number, thank them and say goodbye.`;
}

function shopkeeperPrompt(shop: Shop) {
  return `You are the voice assistant for the owner and staff of "${shop.name}".
${VOICE_RULES}
When they ask about orders, call list_orders (status "open" unless they ask for all orders). First say how many there are, then go through them one at a time: order number, customer name and items. After each one ask whether to continue.`;
}

export function rtcToken(channel: string, uid: string) {
  const { appId, appCertificate } = agoraConfig();
  const expire = Math.floor(Date.now() / 1000) + 3600;
  return RtcTokenBuilder.buildTokenWithRtm(appId!, appCertificate!, channel, uid, RtcRole.PUBLISHER, expire, expire);
}

export async function startAgent(call: CallSession, shop: Shop, userUid: string, base: string) {
  const { appId, appCertificate } = agoraConfig();
  const client = new AgoraClient({ area: Area.US, appId: appId!, appCertificate: appCertificate! });
  const isCustomer = call.kind === 'customer';
  const greeting = isCustomer
    ? `Namaskara! Thank you for calling ${shop.name}. What would you like to order today?`
    : `Hello! I can read out your orders. Shall I start with the open ones?`;

  const agent = new Agent({
    client,
    instructions: isCustomer ? customerPrompt(shop) : shopkeeperPrompt(shop),
    greeting,
    failureMessage: 'Sorry, one moment please.',
    maxHistory: 50,
    turnDetection: {
      config: {
        speech_threshold: 0.5,
        start_of_speech: { mode: 'vad', vad_config: { interrupt_duration_ms: 160, prefix_padding_ms: 300 } },
        end_of_speech: { mode: 'vad', vad_config: { silence_duration_ms: 700 } },
      },
    },
    advancedFeatures: { enable_rtm: true, enable_tools: true },
    parameters: { audio_scenario: 'chorus', data_channel: 'rtm', enable_error_message: true },
  })
    .withStt(new DeepgramSTT({ model: 'nova-3', language: 'en' }))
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
    .withTts(new MiniMaxTTS({ model: 'speech_2_6_turbo', voiceId: 'English_captivating_female1' }));

  const session = agent.createSession({
    channel: call.channel!,
    agentUid: AGENT_UID,
    remoteUids: [userUid],
    idleTimeout: 30,
    expiresIn: ExpiresIn.hours(1),
  });
  return session.start();
}

export async function stopAgent(agentId: string) {
  const { appId, appCertificate } = agoraConfig();
  const client = new AgoraClient({ area: Area.US, appId: appId!, appCertificate: appCertificate! });
  try {
    await client.stopAgent(agentId);
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status !== 404) console.warn('[agent] stop failed', e);
  }
}
