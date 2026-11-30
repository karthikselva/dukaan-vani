import { after, NextRequest, NextResponse } from 'next/server';
import { agoraConfig, DEVICE_UID, deviceRtcToken, publicBaseUrl, startAgent } from '@/lib/agent';
import { newCallToken } from '@/lib/calls';
import { watchPhoneCall } from '@/lib/callwatch';
import { cols, isId, newId, now } from '@/lib/db';
import { deviceAuthorized, deviceStartBody } from '@/lib/device-contract';
import { chipPayload, getDeviceSettings } from '@/lib/device-settings';
import { language } from '@/lib/languages';
import type { CallSession } from '@/lib/types';

/**
 * The ESP32 phone line (esp32/phone-agent) answered a real call: start a customer call
 * for the shop and return what the chip needs to join the Agora channel.
 * Contract (firmware is fixed): Bearer DEVICE_SECRET, body {}, 20 s timeout, reply < 2 KB.
 *
 * After replying, the function keeps running (after()) to watch the transcript and hang up
 * on a goodbye, since no browser polls a phone call. The firmware caps a call at 5 minutes.
 *
 * Env: DEVICE_SECRET (required), DEVICE_SHOP_ID (default: the oldest shop).
 * Language and audio/turn-taking settings: /admin/phone (lib/device-settings.ts); the reply
 * carries them to the chip as `tune`.
 */
export const maxDuration = 300;
const WATCH_MS = (maxDuration - 10) * 1000;

export async function POST(req: NextRequest) {
  if (!deviceAuthorized(req.headers.get('authorization'), process.env.DEVICE_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const { appId } = agoraConfig();
  const base = publicBaseUrl(req.nextUrl.origin);
  if (!agoraConfig().configured || !base) {
    console.error('[device/start] needs Agora credentials and a public base URL');
    return NextResponse.json({ error: 'voice not configured' }, { status: 500 });
  }

  const { shops, calls } = await cols();
  const shopId = process.env.DEVICE_SHOP_ID?.trim();
  const shop = isId(shopId) ? await shops.findOne({ _id: shopId }) : (await shops.find({}, { sort: { createdAt: 1 }, limit: 1 }))[0];
  if (!shop) {
    console.error(`[device/start] shop not found (DEVICE_SHOP_ID=${shopId ?? 'unset'})`);
    return NextResponse.json({ error: 'shop not found' }, { status: 500 });
  }

  const settings = await getDeviceSettings();
  const lang = language(settings.language);
  const call: CallSession = {
    _id: newId(),
    token: newCallToken(),
    shopId: shop._id,
    kind: 'customer',
    mode: 'voice',
    source: 'phone',
    language: lang.code,
    userId: 'phone-line',
    cart: [],
    events: [],
    audio: { tune: { ...settings.tune }, settingsVersion: settings.version },
    createdAt: now(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  call.channel = `dv-${call._id}`;
  await calls.insertOne(call);

  try {
    const agentId = await startAgent(call, shop, String(DEVICE_UID), base, {
      device: true,
      interruptMs: settings.tune.interrupt_ms,
      silenceMs: settings.tune.silence_ms,
      speechThreshold: settings.tune.speech_threshold,
    });
    await calls.updateOne({ _id: call._id }, { $set: { agentId } });
    const body = deviceStartBody({ agent_id: agentId, app_id: appId!, channel: call.channel, token: deviceRtcToken(call.channel), uid: DEVICE_UID, tune: chipPayload(settings) });
    console.log(`[device/start] call ${call._id} shop "${shop.name}" (${lang.code}) agent ${agentId}`);
    after(() => watchPhoneCall(call._id, Date.now() + WATCH_MS).catch((e) => console.error('[device/watch]', e)));
    return NextResponse.json(body);
  } catch (e) {
    console.error('[device/start]', e);
    await calls.updateOne({ _id: call._id }, { $set: { endedAt: now() } });
    return NextResponse.json({ error: 'could not start the agent' }, { status: 502 });
  }
}
