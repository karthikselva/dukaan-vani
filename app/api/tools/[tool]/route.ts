import { NextRequest, NextResponse } from 'next/server';
import { cleanArgs } from '@/lib/calls';
import { cols } from '@/lib/db';
import { runTool } from '@/lib/tools';

/**
 * Called by Agora's cloud when the voice agent uses a tool.
 * Auth: "Authorization: Bearer <call token>", unique per call and expiring
 * with it. The token also fixes the shop, so a call only touches its own shop.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ tool: string }> }) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 401 });
  const call = await (await cols()).calls.findOne({ token });
  if (!call || call.endedAt || call.expiresAt < new Date().toISOString()) {
    return NextResponse.json({ error: 'Call is not active' }, { status: 401 });
  }
  const { tool } = await params;
  const args = cleanArgs(await req.json().catch(() => ({})));
  console.log(`[tool] ${tool}`, JSON.stringify(args));
  return NextResponse.json(await runTool(call, tool, args));
}
