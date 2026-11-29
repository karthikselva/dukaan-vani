import type { CallSession, Order } from './types';

/** Helpers for the super admin's call log (app/admin/calls). */

export const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

type Tone = 'stone' | 'green' | 'amber' | 'red' | 'blue';

/** A tool result that reports failure: an error, or added/placed/updated… false. */
export function toolFailed(result: unknown) {
  if (!result || typeof result !== 'object') return false;
  const r = result as Record<string, unknown>;
  if ('error' in r) return true;
  return ['added', 'removed', 'placed', 'verified', 'updated', 'created', 'confirmed', 'fulfilled', 'cancelled'].some((k) => r[k] === false);
}

export function callOutcome(call: CallSession, order: Order | undefined): { label: string; tone: Tone } {
  if (order) return { label: `order #${order.number}`, tone: 'green' };
  const failed = call.events?.some((e) => toolFailed(e.result) && e.tool !== 'verify_customer');
  if (call.kind === 'customer') {
    if (call.cart?.length) return { label: 'cart not placed', tone: 'amber' };
    return failed ? { label: 'tool errors', tone: 'red' } : { label: 'no order', tone: 'stone' };
  }
  if (failed) return { label: 'tool errors', tone: 'red' };
  return { label: call.events?.length ? 'done' : 'no actions', tone: 'stone' };
}

export function callStatus(call: CallSession) {
  if (call.endedAt) return `ended, ${duration(call.createdAt, call.endedAt)}`;
  if (call.expiresAt < new Date().toISOString()) return 'expired (not hung up)';
  return 'live';
}

export function duration(from: string, to: string) {
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
