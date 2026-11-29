import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createCustomer, onboardShop } from '../actions';
import { Badge, btn, btnGhost, btnRow, Card, ErrorBanner, input } from '@/components/ui';
import { simulatedLoginAllowed } from '@/lib/auth';
import { cols } from '@/lib/db';

type Persona = 'superadmin' | 'shopkeeper' | 'customer';

const loginUrl = (p: { user?: string; email?: string; next: string }) =>
  `/api/login-as?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][])}`;

/**
 * "Simulate login as": pick a persona, then which super admin / shop / customer.
 * With exactly one choice it logs straight in. Real sign-in comes before production.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ as?: string; error?: string }> }) {
  const { as, error } = await searchParams;
  if (!simulatedLoginAllowed()) {
    return <ErrorBanner error="Simulated login is disabled in production. Set ALLOW_SIMULATED_LOGIN=true to enable it." />;
  }

  const { users, shops, members, customers: customerRecords } = await cols();
  const [allUsers, allShops, allMembers, records] = await Promise.all([
    users.find({}, { sort: { name: 1 } }),
    shops.find({}, { sort: { name: 1 } }),
    members.find({}, { sort: { role: -1, email: 1 } }),
    customerRecords.find({}),
  ]);
  const shopName = new Map(allShops.map((s) => [s._id, s.name]));
  const phrasesFor = (email: string) =>
    records.filter((r) => r.email === email).map((r) => `${shopName.get(r.shopId) ?? 'a shop'}: “${r.phrase}”`);
  const memberEmails = new Set(allMembers.map((m) => m.email));
  const superAdmins = allUsers.filter((u) => u.isSuperAdmin);
  const customers = allUsers.filter((u) => !u.isSuperAdmin && !memberEmails.has(u.email));
  const nameOf = new Map(allUsers.map((u) => [u.email, u.name]));
  const shopkeeperCount = memberEmails.size;

  const persona: Persona | null = as === 'superadmin' || as === 'shopkeeper' || as === 'customer' ? as : null;

  // Exactly one choice: skip the picker.
  if (persona === 'superadmin' && superAdmins.length === 1) redirect(loginUrl({ user: superAdmins[0]._id, next: '/admin/catalog' }));
  if (persona === 'customer' && customers.length === 1) redirect(loginUrl({ user: customers[0]._id, next: '/call' }));

  const personas: { key: Persona; title: string; count: string; body: string }[] = [
    { key: 'superadmin', title: 'Super admin', count: `${superAdmins.length} super admin${superAdmins.length === 1 ? '' : 's'}`, body: 'Manages the global product catalog and can see every shop.' },
    { key: 'shopkeeper', title: 'Shopkeeper', count: `${allShops.length} shops · ${shopkeeperCount} shopkeepers`, body: 'Stocks a shop, adds own products and admins, sees orders.' },
    { key: 'customer', title: 'Customer', count: `${customers.length} customer${customers.length === 1 ? '' : 's'}`, body: 'Calls a shop and orders by voice or text.' },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Simulate login as</h1>
        <p className="text-sm text-stone-600">No passwords for now. Real sign-in comes before production.</p>
      </div>
      <ErrorBanner error={error} />

      <div className="grid gap-4 sm:grid-cols-3">
        {personas.map((p) => (
          <Link key={p.key} href={`/login?as=${p.key}`}>
            <div className={`h-full rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-600 ${persona === p.key ? 'border-emerald-700 ring-1 ring-emerald-700' : 'border-stone-200'}`}>
              <h2 className="font-semibold">{p.title}</h2>
              <p className="mt-1 text-xs font-medium text-emerald-800">{p.count}</p>
              <p className="mt-2 text-sm text-stone-600">{p.body}</p>
            </div>
          </Link>
        ))}
      </div>

      {persona === 'superadmin' && (
        <Card title="Which super admin?">
          <ul className="space-y-2">
            {superAdmins.map((u) => (
              <li key={u._id}>
                <a href={loginUrl({ user: u._id, next: '/admin/catalog' })} className={btnRow}>
                  <span>{u.name}</span>
                  <span className="text-xs text-stone-500">{u.email}</span>
                </a>
              </li>
            ))}
          </ul>
          {superAdmins.length === 0 && <p className="text-sm text-stone-500">No super admins. Add one to seed/users.json.</p>}
        </Card>
      )}

      {persona === 'shopkeeper' && (
        <>
          <Card title="Which shop?">
            <ul className="divide-y divide-stone-100">
              {allShops.map((s) => {
                const admins = allMembers.filter((m) => m.shopId === s._id);
                return (
                  <li key={s._id} className="py-3">
                    <div className="mb-2">
                      <span className="font-medium">{s.name}</span> <span className="text-sm text-stone-500">{s.address}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {admins.map((m) => (
                        <a key={m._id} href={loginUrl({ email: m.email, next: `/shops/${s._id}` })} className={btnGhost}>
                          {nameOf.get(m.email) ?? m.email} <Badge>{m.role}</Badge>
                        </a>
                      ))}
                      {admins.length === 0 && <span className="text-sm text-stone-500">No admins</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title="Or onboard a new shop">
            <form action={onboardShop} className="grid gap-2 sm:grid-cols-2">
              <input name="name" required placeholder="Shop name" className={input} />
              <input name="address" placeholder="Area / address" className={input} />
              <input name="ownerName" required placeholder="Owner name" className={input} />
              <input name="ownerEmail" type="email" required placeholder="Owner email" className={input} />
              <button className={`${btn} sm:col-span-2`}>Create shop and log in as owner</button>
            </form>
          </Card>
        </>
      )}

      {persona === 'customer' && (
        <Card title="Which customer?">
          <ul className="space-y-2">
            {customers.map((u) => (
              <li key={u._id}>
                <a href={loginUrl({ user: u._id, next: '/call' })} className={btnRow}>
                  <span>
                    {u.name}
                    <span className="block text-xs font-normal text-stone-500">
                      {phrasesFor(u.email).join(' · ') || 'No secret phrase at any shop yet'}
                    </span>
                  </span>
                  <span className="text-xs text-stone-500">{u.email}</span>
                </a>
              </li>
            ))}
          </ul>
          <form action={createCustomer} className="mt-4 flex gap-2 border-t border-stone-100 pt-4">
            <input name="name" required placeholder="New customer name" className={`${input} flex-1`} />
            <button className={btn}>Add and log in</button>
          </form>
        </Card>
      )}
    </div>
  );
}
