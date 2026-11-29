import { cancelOrderAction, confirmOrderAction, markFulfilled } from '@/app/actions';
import { Badge, btn, btnDanger, btnGhost, Card, rupees } from '@/components/ui';
import type { Order } from '@/lib/types';

export const istTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function Act({ action, shopId, orderId, label, className }: { action: (f: FormData) => Promise<void>; shopId: string; orderId: string; label: string; className: string }) {
  return (
    <form action={action}>
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="orderId" value={orderId} />
      <button className={className}>{label}</button>
    </form>
  );
}

const tone = { placed: 'amber', confirmed: 'blue', fulfilled: 'green', cancelled: 'stone' } as const;

/** Open orders first (oldest = next to pack), then recent closed ones. */
export function OrdersCard({ shopId, orders }: { shopId: string; orders: Order[] }) {
  const open = orders.filter((o) => o.status === 'placed' || o.status === 'confirmed').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const closed = orders.filter((o) => o.status === 'fulfilled' || o.status === 'cancelled').slice(0, 15);
  return (
    <Card title={`Orders (${open.length} open)`}>
      {orders.length === 0 ? (
        <p className="text-sm text-stone-500">No orders yet. Try “Simulate a call”.</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {[...open, ...closed].map((o) => {
            const mustConfirm = o.needsConfirmation && o.status === 'placed';
            return (
              <li key={o._id} className={`flex flex-wrap items-start justify-between gap-3 py-3 text-sm ${o.status === 'cancelled' ? 'opacity-50' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1 font-medium">
                    #{o.number} · {o.customerName}
                    <Badge tone={tone[o.status]}>{o.status}</Badge>
                    {o.verified ? <Badge tone="green">verified</Badge> : <Badge tone="red">unverified</Badge>}
                    {o.payment === 'credit' && <Badge tone="blue">on credit</Badge>}
                    {o.lines.some((l) => l.stock === 'not_checked') && <Badge tone="red">availability not checked</Badge>}
                  </div>
                  <div className="text-stone-600">{o.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}</div>
                  <div className="text-xs text-stone-400">
                    {istTime(o.createdAt)} · {rupees(o.total)}
                    {o.note && ` · ${o.note}`}
                  </div>
                </div>
                {(o.status === 'placed' || o.status === 'confirmed') && (
                  <div className="flex items-center gap-1">
                    {mustConfirm ? (
                      <Act action={confirmOrderAction} shopId={shopId} orderId={o._id} label="Confirm" className={btn} />
                    ) : (
                      <Act action={markFulfilled} shopId={shopId} orderId={o._id} label="Mark fulfilled" className={btnGhost} />
                    )}
                    <Act action={cancelOrderAction} shopId={shopId} orderId={o._id} label="Cancel" className={btnDanger} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
