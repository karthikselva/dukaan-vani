import Link from 'next/link';
import { Panel, rupees } from '@/components/ui';
import { istDay, summarize, topCustomers, topMissed } from '@/lib/analytics';
import type { DemandMiss, Order } from '@/lib/types';

/** Same numbers the shop assistant reads out (daily_summary, top_missed_items, top_customers). */
export function InsightsTab({ orders, misses, href }: { orders: Order[]; misses: DemandMiss[]; href: (p: Record<string, string>) => string }) {
  const now = new Date();
  const { start, end } = istDay(now);
  const today = summarize(orders.filter((o) => o.createdAt >= start && o.createdAt < end));
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const missed = topMissed(misses.filter((m) => m.at >= weekAgo));
  const customers = topCustomers(orders.filter((o) => o.createdAt >= monthAgo), now);

  const tiles: [string, string, string?][] = [
    ['Orders today', String(today.orders)],
    ['Value', rupees(today.value_rupees)],
    ['Packed', String(today.fulfilled)],
    [
      'Pending',
      String(today.pending),
      [today.awaiting_confirmation > 0 && `${today.awaiting_confirmation} to confirm`, today.on_credit_rupees > 0 && `${rupees(today.on_credit_rupees)} on credit`].filter(Boolean).join(' · '),
    ],
  ];
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <Panel key={label} className="p-3">
            <div className="text-xs text-stone-500">{label}</div>
            <div className="text-2xl font-semibold tabular-nums">{value}</div>
            {sub && <div className="text-xs text-stone-500">{sub}</div>}
          </Panel>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Panel className="p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase text-stone-500">Asked for, not stocked · 7 days</h3>
          {missed.length === 0 ? (
            <p className="text-sm text-stone-400">Nothing missed</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {missed.map((m) => (
                <li key={m.item} className="flex justify-between gap-2">
                  <span className="truncate">{m.item}</span>
                  <span className="whitespace-nowrap text-stone-500">
                    ×{m.times}{' '}
                    <Link href={href({ tab: 'stock', add: 'catalog', q: m.item })} className="text-emerald-700 hover:text-emerald-900">
                      Stock it
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase text-stone-500">Top customers · 30 days</h3>
          {customers.top.length === 0 ? (
            <p className="text-sm text-stone-400">No orders yet</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {customers.top.map((c, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">
                    {c.name}
                    {!c.verified && <span className="text-stone-400"> (unverified)</span>}
                  </span>
                  <span className="tabular-nums text-stone-500">
                    {c.orders} · {rupees(c.value_rupees)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel className="p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase text-stone-500">Regulars gone quiet · 7+ days</h3>
          {customers.lapsed_regulars.length === 0 ? (
            <p className="text-sm text-stone-400">None</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {customers.lapsed_regulars.map((c, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">{c.name}</span>
                  <span className="text-stone-500">{c.orders} orders</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
