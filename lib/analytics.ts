/**
 * End-of-day numbers for a shop. Pure functions over orders and misses so
 * they are testable; lib/tools.ts and the shop page load the data.
 * "Today" is the calendar day in India (UTC+05:30).
 */
import { rank, tokens, type Matchable } from './match';
import type { DemandMiss, Order } from './types';

const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** [start, end) ISO strings of an IST calendar day; daysAgo 0 = today. */
export function istDay(now: Date, daysAgo = 0) {
  const istMidnight = Math.floor((now.getTime() + IST_MS) / DAY_MS) * DAY_MS - IST_MS;
  const start = istMidnight - daysAgo * DAY_MS;
  return { start: new Date(start).toISOString(), end: new Date(start + DAY_MS).toISOString() };
}

export function summarize(orders: Order[]) {
  const live = orders.filter((o) => o.status !== 'cancelled');
  const value = live.reduce((s, o) => s + (o.total ?? 0), 0);
  return {
    orders: live.length,
    items: live.reduce((s, o) => s + o.lines.reduce((t, l) => t + l.qty, 0), 0),
    value_rupees: value,
    unpriced_orders: live.filter((o) => o.total === null).length,
    fulfilled: live.filter((o) => o.status === 'fulfilled').length,
    pending: live.filter((o) => o.status === 'placed' || o.status === 'confirmed').length,
    awaiting_confirmation: live.filter((o) => o.needsConfirmation && !o.confirmedAt && o.status === 'placed').length,
    cancelled: orders.length - live.length,
    on_credit_rupees: live.filter((o) => o.payment === 'credit').reduce((s, o) => s + (o.total ?? 0), 0),
  };
}

/** Requests the shop couldn't serve, grouped by wording. */
export function topMissed(misses: DemandMiss[], limit = 5) {
  const groups = new Map<string, { item: string; times: number; last: string }>();
  for (const m of misses) {
    const key = tokens(m.query).join(' ');
    if (!key) continue;
    const g = groups.get(key) ?? { item: m.query, times: 0, last: m.at };
    g.times++;
    if (m.at > g.last) g.last = m.at;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.times - a.times || b.last.localeCompare(a.last)).slice(0, limit);
}

/** By order count, then value. "Lapsed": 2+ orders before, none in the last `lapsedDays`. */
export function topCustomers(orders: Order[], now: Date, limit = 5, lapsedDays = 7) {
  const by = new Map<string, { name: string; verified: boolean; orders: number; value: number; last: string }>();
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    const key = o.customerId ?? `name:${o.customerName.trim().toLowerCase()}`;
    const c = by.get(key) ?? { name: o.customerName, verified: Boolean(o.customerId), orders: 0, value: 0, last: o.createdAt };
    c.orders++;
    c.value += o.total ?? 0;
    if (o.createdAt > c.last) c.last = o.createdAt;
    by.set(key, c);
  }
  const all = [...by.values()];
  const cutoff = new Date(now.getTime() - lapsedDays * DAY_MS).toISOString();
  return {
    top: [...all].sort((a, b) => b.orders - a.orders || b.value - a.value).slice(0, limit).map(({ name, orders: n, value, last, verified }) => ({ name, orders: n, value_rupees: value, last_order: last, verified })),
    lapsed_regulars: all.filter((c) => c.orders >= 2 && c.last < cutoff).map((c) => ({ name: c.name, orders: c.orders, last_order: c.last })),
  };
}

/**
 * What callers asked for that their shop didn't list, across all shops,
 * grouped by the catalog product it matches (every word of the request found
 * in the product) or, with no match, by wording. For the global catalog page.
 */
export function askedForAcrossShops<P extends Matchable & { _id: string }>(misses: DemandMiss[], catalog: P[], limit = 8) {
  const groups = new Map<string, { product: P | null; queries: Set<string>; times: number; shopIds: Set<string>; last: string }>();
  for (const m of misses) {
    const words = tokens(m.query).join(' ');
    if (!words) continue;
    const product = rank(m.query, catalog, 1, 1)[0]?.item ?? null;
    const key = product ? `p:${product._id}` : `q:${words}`;
    const g = groups.get(key) ?? { product, queries: new Set<string>(), times: 0, shopIds: new Set<string>(), last: m.at };
    g.queries.add(m.query.trim().toLowerCase());
    g.times++;
    g.shopIds.add(m.shopId);
    if (m.at > g.last) g.last = m.at;
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map((g) => ({ product: g.product, queries: [...g.queries], times: g.times, shopIds: [...g.shopIds] }));
}
