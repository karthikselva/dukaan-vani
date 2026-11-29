import Link from 'next/link';
import { cancelOrderAction, confirmOrderAction, markFulfilled } from '@/app/actions';
import { Badge, btn, btnGhost, chip, Panel, rupees } from '@/components/ui';
import { istDay } from '@/lib/analytics';
import type { Order } from '@/lib/types';
import { ShopForm } from './ShopForm';

export const istTime = (iso: string, withDay = true) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...(withDay ? { day: 'numeric', month: 'short' } : {}), hour: 'numeric', minute: '2-digit' });

export type OrdersView = 'open' | 'today' | 'all';
const isOpen = (o: Order) => o.status === 'placed' || o.status === 'confirmed';
const items = (o: Order) => o.lines.map((l) => `${l.qty} × ${l.name}`).join(', ');

/** Orders tab: open orders as cards (oldest = next to pack), closed ones folded. */
export function OrdersTab({ shopId, orders, view, href, back }: { shopId: string; orders: Order[]; view: OrdersView; href: (p: Record<string, string>) => string; back: string }) {
  const open = orders.filter(isOpen).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const closed = orders.filter((o) => !isOpen(o)); // newest first, as loaded
  const { start, end } = istDay(new Date());
  const closedAt = (o: Order) => o.fulfilledAt ?? o.cancelledAt ?? o.createdAt;
  const doneToday = closed.filter((o) => closedAt(o) >= start && closedAt(o) < end);

  if (orders.length === 0) {
    return <p className="text-sm text-stone-500">No orders yet. Try “Simulate a call”, or open the shop assistant.</p>;
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={href({ tab: 'orders' })} className={chip(view === 'open')}>
          Open · {open.length}
        </Link>
        <Link href={href({ tab: 'orders', view: 'today' })} className={chip(view === 'today')}>
          Done today · {doneToday.length}
        </Link>
        <Link href={href({ tab: 'orders', view: 'all' })} className={chip(view === 'all')}>
          All
        </Link>
        {view === 'open' && open.length > 1 && <span className="ml-auto hidden text-xs text-stone-500 sm:inline">Oldest first: the next one to pack is on top</span>}
      </div>

      {view === 'today' ? (
        <ClosedList orders={doneToday} empty="Nothing packed or cancelled yet today." />
      ) : (
        <>
          {open.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">No open orders. Nothing to pack right now.</p>
          ) : (
            <ul className="space-y-3">
              {open.map((o) => (
                <OrderCard key={o._id} order={o} shopId={shopId} back={back} />
              ))}
            </ul>
          )}
          {view === 'all' ? (
            closed.length > 0 && (
              <div className="mt-5">
                <h3 className="mb-2 text-xs font-semibold uppercase text-stone-500">Closed orders ({closed.length})</h3>
                <ClosedList orders={closed} empty="" />
              </div>
            )
          ) : (
            closed.length > 0 && (
              <details className="mt-5 text-sm">
                <summary className="cursor-pointer text-stone-500">Recent closed orders ({Math.min(closed.length, 15)})</summary>
                <div className="mt-2">
                  <ClosedList orders={closed.slice(0, 15)} empty="" />
                </div>
              </details>
            )
          )}
        </>
      )}
    </div>
  );
}

function OrderCard({ order: o, shopId, back }: { order: Order; shopId: string; back: string }) {
  const mustConfirm = o.needsConfirmation && o.status === 'placed';
  const hidden = <input type="hidden" name="orderId" value={o._id} />;
  return (
    <li>
      <Panel className={`p-4 ${mustConfirm ? 'border-red-200' : ''}`}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold">
                #{o.number} · {o.customerName}
              </span>
              {mustConfirm && <Badge tone="red">confirm first</Badge>}
              {o.verified ? <Badge tone="green">✓ verified</Badge> : <Badge tone="red">unverified</Badge>}
              {o.status === 'confirmed' && <Badge tone="blue">confirmed</Badge>}
              {o.payment === 'credit' && <Badge tone="blue">on credit</Badge>}
              {o.lines.some((l) => l.stock === 'not_checked') && <Badge tone="red">availability not checked</Badge>}
            </div>
            <p className="mt-1 text-sm text-stone-700">{items(o)}</p>
            <p className="mt-0.5 text-xs text-stone-400">
              {istTime(o.createdAt)} · {rupees(o.total)}
              {o.payment !== 'credit' && ' · pay on delivery'}
              {o.note && ` · ${o.note}`}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {mustConfirm ? (
              <ShopForm action={confirmOrderAction} shopId={shopId} back={back}>
                {hidden}
                <button className={btn}>Confirm</button>
              </ShopForm>
            ) : (
              <ShopForm action={markFulfilled} shopId={shopId} back={back}>
                {hidden}
                <button className={btnGhost} title="Mark fulfilled">
                  ✓ Packed
                </button>
              </ShopForm>
            )}
            <ShopForm action={cancelOrderAction} shopId={shopId} back={back}>
              {hidden}
              <button className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50">Cancel</button>
            </ShopForm>
          </div>
        </div>
      </Panel>
    </li>
  );
}

const tone = { placed: 'amber', confirmed: 'blue', fulfilled: 'green', cancelled: 'stone' } as const;

function ClosedList({ orders, empty }: { orders: Order[]; empty: string }) {
  if (orders.length === 0) return empty ? <p className="text-sm text-stone-500">{empty}</p> : null;
  return (
    <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white px-4 text-sm">
      {orders.map((o) => (
        <li key={o._id} className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 ${o.status === 'cancelled' ? 'text-stone-400' : 'text-stone-600'}`}>
          <span className="min-w-0 flex-1">
            <span className="font-medium text-stone-800">#{o.number}</span> {o.customerName} · {items(o)}
          </span>
          <span className="whitespace-nowrap">
            <span className="text-xs text-stone-400">{istTime(o.createdAt)}</span> {rupees(o.total)} <Badge tone={tone[o.status]}>{o.status === 'fulfilled' ? 'packed' : o.status}</Badge>
            {o.payment === 'credit' && <> <Badge tone="blue">credit</Badge></>}
          </span>
        </li>
      ))}
    </ul>
  );
}
