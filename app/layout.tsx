import type { Metadata } from 'next';
import Link from 'next/link';
import { logoutAction } from './actions';
import { NavLinks, ShopSwitcher, UserMenu, type NavItem } from '@/components/header/HeaderParts';
import { Badge, initials } from '@/components/ui';
import { currentUser } from '@/lib/auth';
import { cols, store } from '@/lib/db';
import './globals.css';

export const metadata: Metadata = { title: 'Dukaan Vani', description: 'Voice ordering for kirana shops' };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [user, s] = await Promise.all([currentUser(), store()]);
  const { members, shops } = await cols();
  const memberships = user ? await members.find({ email: user.email }) : [];
  const isShopkeeper = memberships.length > 0;
  const myShops = isShopkeeper ? await shops.find({ _id: { $in: memberships.map((m) => m.shopId) } }, { sort: { name: 1 } }) : [];

  // Only the nav each persona uses.
  const nav: NavItem[] = !user
    ? []
    : user.isSuperAdmin
      ? [
          { href: '/admin/catalog', label: 'Global catalog', icon: '📚' },
          { href: '/admin/calls', label: 'Call log', icon: '🧾' },
          { href: '/admin/phone', label: 'Phone line', icon: '☎️' },
          { href: '/shops', label: 'All shops', icon: '🏪' },
          { href: '/call', label: 'Simulate a call', icon: '📞' },
        ]
      : isShopkeeper
        ? [
            { href: '/shops', label: 'My shops', icon: '🏪' },
            { href: '/call', label: 'Simulate a call', icon: '📞' },
          ]
        : [{ href: '/call', label: 'Call a shop', icon: '📞' }];

  const db = (
    <span title={s.where}>
      <Badge tone="green">MongoDB</Badge>
    </span>
  );
  const persona = user?.isSuperAdmin ? 'super admin' : isShopkeeper ? 'shopkeeper' : 'customer';

  return (
    <html lang="en">
      <body className="min-h-screen">
        <div className="flex h-1.5" aria-hidden="true">
          <div className="flex-1 bg-saffron" />
          <div className="flex-1 bg-white" />
          <div className="flex-1 bg-india-green" />
        </div>
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
            <Link href="/" className="flex shrink-0 items-center gap-2 text-lg font-bold text-navy">
              {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
              <img src="/logo.svg" alt="" width={50} height={28} />
              Dukaan Vani
            </Link>
            {myShops.length > 0 && <ShopSwitcher shops={myShops.map((x) => ({ _id: x._id, name: x.name }))} />}
            <NavLinks items={nav} />
            {user ? (
              <UserMenu
                name={user.name}
                initials={initials(user.name)}
                subtitle={`${user.email} · ${persona}`}
                avatarTone={user.isSuperAdmin ? 'bg-stone-800' : isShopkeeper ? 'bg-emerald-700' : 'bg-sky-700'}
                badge={user.isSuperAdmin ? <span className="hidden sm:inline"><Badge tone="green">super admin</Badge></span> : undefined}
                nav={nav}
                database={db}
                logout={logoutAction}
              />
            ) : (
              <div className="ml-auto flex items-center gap-3 text-sm">
                {db}
                <Link href="/login" className="text-emerald-700">
                  Simulate login
                </Link>
              </div>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">{children}</main>
      </body>
    </html>
  );
}
