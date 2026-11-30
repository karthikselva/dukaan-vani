import { NextRequest, NextResponse } from 'next/server';
import { endCall } from '@/lib/callwatch';
import { cols } from '@/lib/db';
import { deviceAuthorized } from '@/lib/device-contract';
import { cleanStats, cleanTune } from '@/lib/device-tune';

/**
 * The phone line hung up (caller left, 30 s of silence, 5 min cap, or the agent left):
 * save the transcript, stop the agent, end the call.
 * Body {"agent_id": "...", "stats": {...}, "tune": {...}, "ver": n}: newer firmware also sends
 * the call's audio stats and the settings it ran with (shown on /admin/phone).
 * Idempotent; the firmware ignores the reply.
 */
export async function POST(req: NextRequest) {
  if (!deviceAuthorized(req.headers.get('authorization'), process.env.DEVICE_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const agentId = typeof body.agent_id === 'string' ? body.agent_id.slice(0, 128) : '';
  if (agentId) {
    const { calls } = await cols();
    const call = await calls.findOne({ agentId, source: 'phone' });
    if (call) {
      const stats = cleanStats(body.stats);
      if (stats) {
        const audio = {
          stats,
          tune: body.tune ? cleanTune(body.tune, call.audio?.tune) : call.audio?.tune,
          settingsVersion: Number.isFinite(Number(body.ver)) ? Number(body.ver) : call.audio?.settingsVersion,
        };
        await calls.updateOne({ _id: call._id }, { $set: { audio } });
      }
      await endCall(call);
    }
  }
  return NextResponse.json({ success: true });
}
