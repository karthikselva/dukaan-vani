import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createCustomer, onboardShop } from '../actions';
import { Badge, btn, ErrorBanner, initials, input, Panel } from '@/components/ui';
import { simulatedLoginAllowed } from '@/lib/auth';
import { cols } from '@/lib/db';

type Persona = 'superadmin' | 'shopkeeper' | 'customer';

const loginUrl = (p: { user?: string; email?: string; next: string }) =>
  `/api/login-as?${new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][])}`;

const Avatar = ({ name, tone = 'bg-emerald-700' }: { name: string; tone?: string }) => (
  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-white ${tone}`}>{initials(name)}</span>
);
const row = 'flex w-full items-center gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-emerald-600';
const back = (
  <Link href="/login" className="text-sm text-emerald-700 hover:text-emerald-900">
    ← Back
  </Link>
);

/**
 * Simulated login, one question at a time: "Who are you?", then which shop
 * and person. With exactly one choice it logs straight in. Real sign-in comes before production.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ as?: string; error?: string }> }) {
  const { as, error } = await searchParams;
  if (!simulatedLoginAllowed()) {
    return <ErrorBanner error="Simulated login is disabled in production. Set ALLOW_SIMULATED_LOGIN=true to enable it." />;
  }

  const { users, shops, members, customers: customerRecords, listings } = await cols();
  const [allUsers, allShops, allMembers, records] = await Promise.all([
    users.find({}, { sort: { name: 1 } }),
    shops.find({}, { sort: { name: 1 } }),
    members.find({}, { sort: { role: -1, email: 1 } }),
    customerRecords.find({}),
  ]);
  const shopName = new Map(allShops.map((s) => [s._id, s.name]));
  const memberEmails = new Set(allMembers.map((m) => m.email));
  const superAdmins = allUsers.filter((u) => u.isSuperAdmin);
  const customers = allUsers.filter((u) => !u.isSuperAdmin && !memberEmails.has(u.email));
  const nameOf = new Map(allUsers.map((u) => [u.email, u.name]));

  const persona: Persona | null = as === 'superadmin' || as === 'shopkeeper' || as === 'customer' ? as : null;

  // Exactly one choice: skip the picker.
  if (persona === 'superadmin' && superAdmins.length === 1) redirect(loginUrl({ user: superAdmins[0]._id, next: '/admin/catalog' }));
  if (persona === 'customer' && customers.length === 1) redirect(loginUrl({ user: customers[0]._id, next: '/call' }));

  return (
    <div className="mx-auto max-w-xl">
      <ErrorBanner error={error} />

      {!persona && (
        <div className="pt-4">
          <h1 className="text-2xl font-semibold">Welcome to Dukaan Vani</h1>
          <p className="text-stone-600">Who are you?</p>
          <div className="mt-6 space-y-3">
            {(
              [
                ['shopkeeper', '🏪', 'I run a shop', 'Take orders, manage stock and customers'],
                ['customer', '🛒', 'I want to order', 'Call a shop and order by voice or text'],
              ] as const
            ).map(([key, icon, title, body]) => (
              <Link key={key} href={`/login?as=${key}`} className={`${row} py-5`}>
                <span className="text-3xl" aria-hidden>
                  {icon}
                </span>
                <span className="flex-1">
                  <span className="block text-lg font-semibold">{title}</span>
                  <span className="block text-sm text-stone-500">{body}</span>
                </span>
                <span className="text-2xl text-stone-300">›</span>
              </Link>
            ))}
          </div>
          <p className="mt-6 text-center text-sm">
            <Link href="/login?as=superadmin" className="text-stone-500 hover:text-stone-800">
              Dukaan Vani team? <span className="text-emerald-700">Admin login</span>
            </Link>
          </p>
          <p className="mt-2 text-center text-xs text-stone-400">Simulated login: no passwords until production.</p>
        </div>
      )}

      {persona === 'shopkeeper' && (
        <div>
          {back}
          <h1 className="mt-2 text-2xl font-semibold">🏪 Which shop is yours?</h1>
          <p className="text-sm text-stone-500">Pick your shop, then your name.</p>
          <ul className="mt-4 space-y-3">
            {await Promise.all(
              allShops.map(async (s) => {
                const admins = allMembers.filter((m) => m.shopId === s._id);
                const stocked = (await listings.count({ shopId: s._id })) > 0;
                return (
                  <li key={s._id}>
                    <Panel className="p-4">
                      <div className="font-medium">
                        {s.name}
                        <span className="font-normal text-stone-500">
                          {s.address && ` · ${s.address}`}
                          {!stocked && ' · no stock added yet'}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {admins.map((m) => (
                          <a
                            key={m._id}
                            href={loginUrl({ email: m.email, next: `/shops/${s._id}` })}
                            className="flex items-center gap-2 rounded-full border border-stone-300 bg-white py-1 pl-1 pr-3 text-sm hover:border-emerald-600 hover:bg-emerald-50"
                          >
                            <Avatar name={nameOf.get(m.email) ?? m.email} />
                            {nameOf.get(m.email) ?? m.email} <Badge>{m.role}</Badge>
                          </a>
                        ))}
                        {admins.length === 0 && <span className="text-sm text-stone-500">No admins</span>}
                      </div>
                    </Panel>
                  </li>
                );
              }),
            )}
          </ul>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-emerald-700">My shop isn’t here: add a new shop</summary>
            <Panel className="mt-2 p-4">
              <form action={onboardShop} className="grid gap-2 sm:grid-cols-2">
                <input name="name" required placeholder="Shop name" className={input} />
                <input name="address" placeholder="Area / address" className={input} />
                <input name="ownerName" required placeholder="Your name" className={input} />
                <input name="ownerEmail" type="email" required placeholder="Your email" className={input} />
                <button className={`${btn} sm:col-span-2`}>Create shop and log in</button>
              </form>
            </Panel>
          </details>
        </div>
      )}

      {persona === 'customer' && (
        <div>
          {back}
          <h1 className="mt-2 text-2xl font-semibold">🛒 Who’s ordering?</h1>
          <p className="text-sm text-stone-500">Pick your name.</p>
          <ul className="mt-4 space-y-2">
            {customers.map((u) => {
              const at = records.filter((r) => r.email === u.email).map((r) => shopName.get(r.shopId) ?? 'a shop');
              return (
                <li key={u._id}>
                  <a href={loginUrl({ user: u._id, next: '/call' })} className={row}>
                    <Avatar name={u.name} tone="bg-sky-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{u.name}</span>
                      <span className="block truncate text-xs text-stone-500">{at.length ? `Customer at ${at.join(', ')}` : 'Not a customer at any shop yet'}</span>
                    </span>
                    <span className="text-xl text-stone-300">›</span>
                  </a>
                </li>
              );
            })}
          </ul>
          {customers.length === 0 && <p className="mt-4 text-sm text-stone-500">No customers yet.</p>}
          <details className="mt-4" open={customers.length === 0}>
            <summary className="cursor-pointer text-sm text-emerald-700">I’m new here</summary>
            <form action={createCustomer} className="mt-2 flex gap-2">
              <input name="name" required placeholder="Your name" className={`${input} flex-1`} />
              <button className={btn}>Continue</button>
            </form>
          </details>
          <p className="mt-6 text-xs text-stone-400">Secret phrases show after login, on the shop you call.</p>
        </div>
      )}

      {persona === 'superadmin' && (
        <div>
          {back}
          <h1 className="mt-2 text-2xl font-semibold">Admin login</h1>
          <p className="text-sm text-stone-500">Manages the product list every shop picks from.</p>
          <ul className="mt-4 space-y-2">
            {superAdmins.map((u) => (
              <li key={u._id}>
                <a href={loginUrl({ user: u._id, next: '/admin/catalog' })} className={row}>
                  <Avatar name={u.name} tone="bg-stone-800" />
                  <span className="flex-1 font-medium">{u.name}</span>
                  <span className="text-xs text-stone-500">{u.email}</span>
                </a>
              </li>
            ))}
          </ul>
          {superAdmins.length === 0 && <p className="mt-4 text-sm text-stone-500">No super admins. Add one to seed/users.json.</p>}
        </div>
      )}
    </div>
  );
}
