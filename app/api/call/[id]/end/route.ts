import { NextResponse } from 'next/server';
import { agentTranscript, stopAgent } from '@/lib/agent';
import { ownCall } from '@/lib/calls';
import { cols, now } from '@/lib/db';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  let transcript = call.transcript;
  if (call.agentId && call.channel && !call.endedAt) {
    // Save the transcript before stopping; Agora drops it with the agent.
    transcript = (await agentTranscript(call.agentId, call.channel)) ?? transcript;
    await stopAgent(call.agentId);
  }
  await (await cols()).calls.updateOne({ _id: call._id }, { $set: { endedAt: now(), ...(transcript ? { transcript } : {}) } });
  return NextResponse.json({ ok: true });
}
