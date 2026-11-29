import { NextResponse } from 'next/server';
import { stopAgent } from '@/lib/agent';
import { ownCall } from '@/lib/calls';
import { cols, now } from '@/lib/db';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (call.agentId && !call.endedAt) await stopAgent(call.agentId);
  await (await cols()).calls.updateOne({ _id: call._id }, { $set: { endedAt: now() } });
  return NextResponse.json({ ok: true });
}
