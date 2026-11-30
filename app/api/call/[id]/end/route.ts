import { NextResponse } from 'next/server';
import { ownCall } from '@/lib/calls';
import { endCall } from '@/lib/callwatch';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await endCall(call);
  return NextResponse.json({ ok: true });
}
