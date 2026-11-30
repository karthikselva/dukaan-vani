import { NextRequest, NextResponse } from 'next/server';
import { endCall } from '@/lib/callwatch';
import { cols } from '@/lib/db';
import { deviceAuthorized } from '@/lib/device-contract';

/**
 * The phone line hung up (caller left, 30 s of silence, 5 min cap, or the agent left):
 * save the transcript, stop the agent, end the call. Body {"agent_id": "..."}.
 * Idempotent; the firmware ignores the reply.
 */
export async function POST(req: NextRequest) {
  if (!deviceAuthorized(req.headers.get('authorization'), process.env.DEVICE_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const agentId = typeof body.agent_id === 'string' ? body.agent_id.slice(0, 128) : '';
  if (agentId) {
    const call = await (await cols()).calls.findOne({ agentId, source: 'phone' });
    if (call) await endCall(call);
  }
  return NextResponse.json({ success: true });
}
