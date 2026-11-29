import { NextResponse } from 'next/server';
import { cleanArgs, ownCall } from '@/lib/calls';
import { runTool } from '@/lib/tools';

/** Text simulation: the browser calls the same tools the voice agent would. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call || call.endedAt) return NextResponse.json({ error: 'Call not found or ended' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const result = await runTool(call, String(body.tool ?? ''), cleanArgs(body.args));
  return NextResponse.json({ result });
}
