import Link from 'next/link';
import { Badge, Card, input, rupees } from '@/components/ui';
import { requireSuperAdmin } from '@/lib/auth';
import { callOutcome, callStatus, istTime } from '@/lib/callLog';
import { cols } from '@/lib/db';
import type { Filter } from '@/lib/store/store';
import type { CallSession } from '@/lib/types';

const LIMIT = 200;

/** Super admin: every call across all shops, newest first. */
export default async function CallsPage({ searchParams }: { searchParams: Promise<{ shop?: string; kind?: string; mode?: string }> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const { calls, shops, users, customers, orders } = await cols();

  const filter: Filter<CallSession> = {};
  if (sp.shop) filter.shopId = sp.shop;
  if (sp.kind === 'customer' || sp.kind === 'shopkeeper') filter.kind = sp.kind;
  if (sp.mode === 'voice' || sp.mode === 'text') filter.mode = sp.mode;

  const [rows, allShops, total] = await Promise.all([
    calls.find(filter, { sort: { createdAt: -1 }, limit: LIMIT }),
    shops.find({}, { sort: { name: 1 } }),
    calls.count(filter),
  ]);
  const ids = (key: 'userId' | 'customerId' | 'orderId') => [...new Set(rows.flatMap((r) => (r[key] ? [r[key]!] : [])))];
  const [us, cs, os] = await Promise.all([
    users.find({ _id: { $in: ids('userId') } }),
    customers.find({ _id: { $in: ids('customerId') } }),
    orders.find({ _id: { $in: ids('orderId') } }),
  ]);
  const shopName = new Map(allShops.map((s) => [s._id, s.name]));
  const userName = new Map(us.map((u) => [u._id, u.name]));
  const customerName = new Map(cs.map((c) => [c._id, c.name]));
  const orderById = new Map(os.map((o) => [o._id, o]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Call sessions</h1>
        <p className="text-sm text-stone-600">
          Every customer and shopkeeper call across all shops, with what was said and each tool the assistant used.
          {total > rows.length && ` Showing the latest ${rows.length} of ${total}.`}
        </p>
      </div>
      <Card
        title={`${total} calls`}
        action={
          <form className="flex flex-wrap gap-2">
            <select name="shop" defaultValue={sp.shop ?? ''} className={input}>
              <option value="">All shops</option>
              {allShops.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>
            <select name="kind" defaultValue={sp.kind ?? ''} className={input}>
              <option value="">Customer + shopkeeper</option>
              <option value="customer">Customer</option>
              <option value="shopkeeper">Shopkeeper</option>
            </select>
            <select name="mode" defaultValue={sp.mode ?? ''} className={input}>
              <option value="">Voice + text</option>
              <option value="voice">Voice</option>
              <option value="text">Text</option>
            </select>
            <button className="rounded-md border border-stone-300 px-3 text-sm hover:bg-stone-100">Filter</button>
          </form>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-stone-500">
              <tr>
                <th className="py-2">When (IST)</th>
                <th>Shop</th>
                <th>Call</th>
                <th>Signed in as</th>
                <th>Caller</th>
                <th>Tools</th>
                <th>Outcome</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((c) => {
                const order = c.orderId ? orderById.get(c.orderId) : undefined;
                const outcome = callOutcome(c, order);
                const status = callStatus(c);
                return (
                  <tr key={c._id} className="hover:bg-stone-50">
                    <td className="py-2 whitespace-nowrap">
                      <Link href={`/admin/calls/${c._id}`} className="font-medium text-emerald-800 hover:underline">
                        {istTime(c.createdAt)}
                      </Link>
                    </td>
                    <td>{shopName.get(c.shopId) ?? '—'}</td>
                    <td className="whitespace-nowrap">
                      <Badge tone={c.kind === 'customer' ? 'blue' : 'stone'}>{c.kind}</Badge>{' '}
                      <span className="text-stone-500">{c.source === 'phone' ? 'phone' : c.mode}{c.language ? ` · ${c.language}` : ''}</span>
                    </td>
                    <td className="text-stone-600">{c.source === 'phone' ? 'Phone line' : userName.get(c.userId) ?? '—'}</td>
                    <td>{c.customerId ? customerName.get(c.customerId) ?? 'verified' : c.kind === 'customer' ? <span className="text-stone-400">unverified</span> : '—'}</td>
                    <td className="text-stone-600">{c.events?.length ?? 0}</td>
                    <td>
                      <Badge tone={outcome.tone}>{outcome.label}</Badge>
                      {order && <span className="ml-1 text-stone-500">{rupees(order.total)}</span>}
                    </td>
                    <td className="text-stone-500">{status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="py-6 text-center text-sm text-stone-500">No calls yet.</p>}
        </div>
      </Card>
    </div>
  );
}
