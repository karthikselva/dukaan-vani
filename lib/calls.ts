import 'server-only';
import { randomBytes } from 'crypto';
import { currentUser } from './auth';
import { cols, isId } from './db';
import type { CallSession } from './types';

export const newCallToken = () => randomBytes(24).toString('base64url');

/** The signed-in user's own call, or null. */
export async function ownCall(id: string): Promise<CallSession | null> {
  const user = await currentUser();
  if (!user || !isId(id)) return null;
  const call = await (await cols()).calls.findOne({ _id: id });
  return call && call.userId === user._id ? call : null;
}

/** Drops placeholders Agora leaves when the model omits an optional argument. */
export function cleanArgs(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(
      ([, v]) => v !== null && v !== undefined && v !== '' && !(typeof v === 'string' && /^\{\{.*\}\}$/.test(v)),
    ),
  );
}
