import { NextResponse } from 'next/server';
import { agentTranscript } from '@/lib/agent';
import { ownCall } from '@/lib/calls';
import { cols, now } from '@/lib/db';
import { findHangup } from '@/lib/hangup';
import type { CallSession } from '@/lib/types';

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
  // The server decides when the call is over: a goodbye from either side in the new lines.
  // The newest line is re-checked on every poll: Agora fills in the agent's line while it is
  // being spoken ("Your order is placed." ... "Thank you! Goodbye."), so it is only final
  // once a newer line follows.
  if (live && live.length > 0 && !call.hangupAt) {
    const orderPending = call.cart.length > 0 && !call.orderId;
    const hit = findHangup(live, call.transcriptChecked ?? 0, orderPending);
    const set: Partial<CallSession> = { transcriptChecked: live.length - 1 };
    if (hit) {
      set.hangupAt = now();
      set.hangup = { by: hit.by, phrase: hit.phrase };
      console.log(`[call ${call._id}] hang-up: ${hit.by} said "${hit.phrase}"`);
    }
    if (hit || set.transcriptChecked !== call.transcriptChecked) {
      await (await cols()).calls.updateOne({ _id: call._id }, { $set: set });
      Object.assign(call, set);
    }
  }
  const { token, ...safe } = call;
  void token;
  return NextResponse.json({ call: safe, order, transcript: live ?? call.transcript ?? [] });
}
