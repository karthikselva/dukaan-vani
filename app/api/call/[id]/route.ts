import { NextResponse } from 'next/server';
import { agentTranscript } from '@/lib/agent';
import { ownCall } from '@/lib/calls';
import { cols } from '@/lib/db';

/** Live state of the caller's own call: cart, tool log and placed order. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const order = call.orderId ? await (await cols()).orders.findOne({ _id: call.orderId }) : null;
  // Live voice call: read the transcript from Agora; ended call: the saved copy.
  const live = call.agentId && call.channel && !call.endedAt ? await agentTranscript(call.agentId, call.channel) : null;
  // Keep a copy as it grows: if the caller closes the tab or the agent idles out,
  // End is never pressed and Agora drops the history with the agent.
  if (live && live.length > (call.transcript?.length ?? 0)) {
    await (await cols()).calls.updateOne({ _id: call._id }, { $set: { transcript: live } });
  }
  const { token, ...safe } = call;
  void token;
  return NextResponse.json({ call: safe, order, transcript: live ?? call.transcript ?? [] });
}
