import Link from 'next/link';
import { Card } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { cols } from '@/lib/db';

export default async function Home() {
  const user = await requireUser();
  const { members, shops } = await cols();
  const mine = user.isSuperAdmin
    ? await shops.count({})
    : await members.count({ email: user.email });

  const tiles = [
    ...(user.isSuperAdmin
      ? [
          { href: '/admin/catalog', title: 'Global catalog', body: 'Add the products every shop can pick from.' },
          { href: '/admin/calls', title: 'Call log', body: 'Every call across all shops: transcript, tool calls and the order placed.' },
        ]
      : []),
    { href: '/shops', title: user.isSuperAdmin ? `All shops (${mine})` : `My shops (${mine})`, body: 'Onboard a shop, stock it from the catalog, add your own products and admins, see orders.' },
    { href: '/call', title: 'Simulate a call', body: 'Pick a shop and order by voice or text. Stock is checked as you go.' },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Namaskara, {user.name.split(' ')[0]}</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="block">
            <Card title={t.title}>
              <p className="text-sm text-stone-600">{t.body}</p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
