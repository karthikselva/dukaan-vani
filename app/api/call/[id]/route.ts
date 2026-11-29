import { NextResponse } from 'next/server';
import { ownCall } from '@/lib/calls';
import { cols } from '@/lib/db';

/** Live state of the caller's own call: cart, tool log and placed order. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const call = await ownCall((await params).id);
  if (!call) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const order = call.orderId ? await (await cols()).orders.findOne({ _id: call.orderId }) : null;
  const { token, ...safe } = call;
  void token;
  return NextResponse.json({ call: safe, order });
}
