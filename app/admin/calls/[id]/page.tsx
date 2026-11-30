import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, rupees } from '@/components/ui';
import { requireSuperAdmin } from '@/lib/auth';
import { callOutcome, callStatus, istTime, toolFailed } from '@/lib/callLog';
import { cols, isId } from '@/lib/db';

/** Super admin: one call in full — transcript, every tool call with its result, and the order. */
export default async function CallDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  if (!isId(id)) notFound();
  const { calls, shops, users, customers, orders } = await cols();
  const call = await calls.findOne({ _id: id });
  if (!call) notFound();
  const [shop, user, customer, order] = await Promise.all([
    shops.findOne({ _id: call.shopId }),
    users.findOne({ _id: call.userId }),
    call.customerId ? customers.findOne({ _id: call.customerId }) : null,
    call.orderId ? orders.findOne({ _id: call.orderId }) : null,
  ]);
  const outcome = callOutcome(call, order ?? undefined);
  const transcript = call.transcript ?? [];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/calls" className="text-sm text-emerald-700 hover:underline">← All calls</Link>
        <h1 className="mt-1 text-2xl font-semibold">
          {call.kind === 'customer' ? 'Customer' : 'Shopkeeper'} call · {shop?.name ?? 'unknown shop'}
        </h1>
        <p className="text-sm text-stone-600">
          {istTime(call.createdAt)} IST · {call.source === 'phone' ? 'phone line' : call.mode}{call.language ? ` (${call.language})` : ''} · {callStatus(call)}
          {call.source === 'phone' ? '' : ` · signed in as ${user?.name ?? '—'}${user?.email ? ` (${user.email})` : ''}`}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge tone={outcome.tone}>{outcome.label}</Badge>
          {call.kind === 'customer' && (customer ? <Badge tone="green">verified: {customer.name}</Badge> : <Badge>unverified</Badge>)}
          {call.verifyAttempts ? <Badge tone="amber">{call.verifyAttempts} failed phrase attempt(s)</Badge> : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Transcript">
          {call.mode === 'text' ? (
            <p className="text-sm text-stone-500">Text simulation: no speech. The tool log shows everything that happened.</p>
          ) : transcript.length === 0 ? (
            <p className="text-sm text-stone-500">No transcript was saved for this call.</p>
          ) : (
            <ol className="space-y-2 text-sm">
              {transcript.map((l, i) => (
                <li key={i} className={l.role === 'user' ? 'text-stone-900' : 'text-emerald-900'}>
                  <span className="mr-2 text-xs font-semibold uppercase text-stone-400">{l.role === 'user' ? 'Caller' : 'Assistant'}</span>
                  {l.text}
                </li>
              ))}
            </ol>
          )}
        </Card>

        <div className="space-y-6">
          {order && (
            <Card title={`Order #${order.number}`} action={<Badge tone="green">{order.status}</Badge>}>
              <ul className="space-y-1 text-sm">
                {order.lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span>{l.qty} × {l.name}</span>
                    <span className="text-stone-500">{rupees(l.price === null ? null : l.price * l.qty)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 border-t border-stone-100 pt-2 text-sm">
                <span className="font-medium">Total {rupees(order.total)}</span>
                <span className="text-stone-500"> · {order.payment === 'credit' ? 'on credit' : 'pay on delivery'} · {order.customerName}</span>
              </p>
              {order.note && <p className="mt-1 text-sm text-stone-500">Note: {order.note}</p>}
            </Card>
          )}
          {!order && call.cart.length > 0 && (
            <Card title="Cart (never placed)">
              <ul className="space-y-1 text-sm">
                {call.cart.map((l, i) => <li key={i}>{l.qty} × {l.name}</li>)}
              </ul>
            </Card>
          )}

          <Card title={`Tool calls (${call.events.length})`}>
            {call.events.length === 0 ? (
              <p className="text-sm text-stone-500">The assistant made no tool calls that reached the server.</p>
            ) : (
              <ol className="space-y-3">
                {call.events.map((e, i) => {
                  const failed = toolFailed(e.result);
                  return (
                    <li key={i} className={`rounded-md border p-3 text-xs ${failed ? 'border-red-200 bg-red-50' : 'border-stone-200'}`}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold">{e.tool}</span>
                        <span className="text-stone-400">{istTime(e.at)}</span>
                      </div>
                      <pre className="overflow-x-auto whitespace-pre-wrap text-stone-600">{JSON.stringify(e.args)}</pre>
                      <details className="mt-1">
                        <summary className="cursor-pointer text-stone-500">Result</summary>
                        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap text-stone-700">{JSON.stringify(e.result, null, 2)}</pre>
                      </details>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
