import Link from 'next/link';
import { createShop } from '../actions';
import { Badge, btn, Card, ErrorBanner, input } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { cols } from '@/lib/db';

export default async function ShopsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const { shops, members, listings, orders } = await cols();
  const memberships = await members.find({ email: user.email });
  const role = new Map(memberships.map((m) => [m.shopId, m.role]));
  const list = user.isSuperAdmin
    ? await shops.find({}, { sort: { name: 1 } })
    : await shops.find({ _id: { $in: memberships.map((m) => m.shopId) } }, { sort: { name: 1 } });
  const stats = await Promise.all(
    list.map(async (s) => ({
      items: await listings.count({ shopId: s._id }),
      open: await orders.count({ shopId: s._id, status: 'placed' }),
    })),
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{user.isSuperAdmin ? 'All shops' : 'My shops'}</h1>
      <ErrorBanner error={error} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((s, i) => (
          <Link key={s._id} href={`/shops/${s._id}`}>
            <Card title={s.name} action={role.get(s._id) ? <Badge>{role.get(s._id)}</Badge> : <Badge tone="amber">super admin</Badge>}>
              <p className="text-sm text-stone-500">{s.address}</p>
              <p className="mt-2 text-sm">
                {stats[i].items} items · {stats[i].open} open orders
              </p>
            </Card>
          </Link>
        ))}
        {list.length === 0 && <p className="text-sm text-stone-500">You are not an admin of any shop yet. Onboard one below.</p>}
      </div>
      <Card title="Onboard a new shop">
        <form action={createShop} className="flex flex-wrap gap-2">
          <input name="name" required placeholder="Shop name" className={`${input} flex-1`} />
          <input name="address" placeholder="Area / address" className={`${input} flex-1`} />
          <button className={btn}>Create shop</button>
        </form>
        <p className="mt-2 text-xs text-stone-500">You become its owner and can add more admins.</p>
      </Card>
    </div>
  );
}
