import { NextResponse } from 'next/server';
import { ownCall } from '@/lib/calls';
import { syncTranscript } from '@/lib/callwatch';
import { cols } from '@/lib/db';

/**
 * Live state of the caller's own call: cart, tool log and placed order.
 * Each poll also syncs the transcript and runs hang-up detection (lib/callwatch.ts);
 * the browser hangs up once `hangupAt` is set and the agent stops speaking.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const order = call.orderId ? await (await cols()).orders.findOne({ _id: call.orderId }) : null;
  // Live voice call: the transcript from Agora; ended call: the saved copy.
  const live = await syncTranscript(call);
  const { token, ...safe } = call;
  void token;
  return NextResponse.json({ call: safe, order, transcript: live ?? call.transcript ?? [] });
}
