import type { Metadata } from 'next';
import Link from 'next/link';
import { logoutAction } from './actions';
import { currentUser } from '@/lib/auth';
import { cols, store } from '@/lib/db';
import './globals.css';

export const metadata: Metadata = { title: 'Dukaan Vani', description: 'Voice ordering for kirana shops' };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [user, s] = await Promise.all([currentUser(), store()]);
  const isShopkeeper = user ? (await (await cols()).members.count({ email: user.email })) > 0 : false;
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
            <Link href="/" className="text-lg font-bold text-emerald-800">
              Dukaan Vani
            </Link>
            {user && (
              <nav className="flex gap-4 text-sm text-stone-600">
                {user.isSuperAdmin && <Link href="/admin/catalog" className="hover:text-stone-900">Global catalog</Link>}
                {user.isSuperAdmin && <Link href="/admin/calls" className="hover:text-stone-900">Call log</Link>}
                {(user.isSuperAdmin || isShopkeeper) && <Link href="/shops" className="hover:text-stone-900">{user.isSuperAdmin ? 'All shops' : 'My shops'}</Link>}
                <Link href="/call" className="hover:text-stone-900">Simulate a call</Link>
              </nav>
            )}
            <div className="ml-auto flex items-center gap-3 text-sm">
              {!user && <Link href="/login" className="text-emerald-700">Simulate login</Link>}
              <span
                title={s.where}
                className={`rounded-full px-2 py-0.5 text-xs ${s.kind === 'mongodb' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}
              >
                {s.kind === 'mongodb' ? 'MongoDB' : 'SQLite (local fallback)'}
              </span>
              {user && (
                <>
                  <span className="text-stone-600">
                    {user.name}
                    {user.isSuperAdmin && <span className="ml-1 text-xs text-emerald-700">(super admin)</span>}
                  </span>
                  <Link href="/login" className="text-emerald-700 hover:text-emerald-900">Switch persona</Link>
                  <form action={logoutAction}>
                    <button className="text-stone-500 hover:text-stone-900">Log out</button>
                  </form>
                </>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
      </body>
    </html>
  );
}
