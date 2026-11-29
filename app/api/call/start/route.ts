import { NextRequest, NextResponse } from 'next/server';
import { agoraConfig, isVoiceLanguageAvailable, publicBaseUrl, rtcToken, startAgent } from '@/lib/agent';
import { language } from '@/lib/languages';
import { canManageShop, currentUser } from '@/lib/auth';
import { newCallToken } from '@/lib/calls';
import { cols, isId, newId, now } from '@/lib/db';
import type { CallSession } from '@/lib/types';

/**
 * Starts a simulated call to a shop.
 * kind "customer": anyone signed in can call any shop.
 * kind "shopkeeper": only that shop's admins (asks "list my orders").
 * mode "voice" needs Agora credentials and a public URL; "text" needs nothing.
 */
export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const kind = body.kind === 'shopkeeper' ? 'shopkeeper' : 'customer';
  const mode = body.mode === 'voice' ? 'voice' : 'text';
  const lang = language(body.language);
  if (mode === 'voice' && !isVoiceLanguageAvailable(lang.code)) {
    return NextResponse.json({ error: `${lang.name} needs NEXT_SARVAM_API_KEY (Sarvam speech) on the server.` }, { status: 400 });
  }
  if (!isId(body.shopId)) return NextResponse.json({ error: 'shopId is required' }, { status: 400 });

  const { shops, calls } = await cols();
  const shop = await shops.findOne({ _id: body.shopId });
  if (!shop) return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
  if (kind === 'shopkeeper' && !(await canManageShop(user, shop._id))) {
    return NextResponse.json({ error: "Only this shop's admins can do that" }, { status: 403 });
  }

  let base: string | null = null;
  if (mode === 'voice') {
    const missing: string[] = [];
    if (!agoraConfig().configured) missing.push('NEXT_PUBLIC_AGORA_APP_ID and NEXT_AGORA_APP_CERTIFICATE');
    base = publicBaseUrl(req.nextUrl.origin);
    if (!base) missing.push('PUBLIC_BASE_URL (a public https URL for this app, e.g. from `npx cloudflared tunnel --url http://localhost:3000`)');
    if (missing.length) {
      return NextResponse.json({ error: `Voice needs ${missing.join(' and ')}. Use the text simulation meanwhile.` }, { status: 400 });
    }
  }

  const call: CallSession = {
    _id: newId(),
    token: newCallToken(),
    shopId: shop._id,
    kind,
    mode,
    language: lang.code,
    userId: user._id,
    cart: [],
    events: [],
    createdAt: now(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
  if (mode === 'text') {
    await calls.insertOne(call);
    return NextResponse.json({ callId: call._id });
  }

  const uid = String(Math.floor(Math.random() * 9_000_000) + 1000);
  call.channel = `dv-${call._id}`;
  await calls.insertOne(call);
  try {
    const agentId = await startAgent(call, shop, uid, base!);
    await calls.updateOne({ _id: call._id }, { $set: { agentId } });
    return NextResponse.json({
      callId: call._id,
      appId: agoraConfig().appId,
      channel: call.channel,
      uid,
      token: rtcToken(call.channel, uid),
    });
  } catch (e) {
    console.error('[call/start]', e);
    await calls.updateOne({ _id: call._id }, { $set: { endedAt: now() } });
    return NextResponse.json({ error: `Could not start the voice agent: ${e instanceof Error ? e.message : e}` }, { status: 502 });
  }
}
