'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { menuItem } from '../ui';

export type NavItem = { href: string; label: string; icon: string };

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** Top nav: only the links this persona uses. Hidden on phone (they move into the avatar menu). */
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav className="hidden gap-4 text-sm text-stone-600 md:flex">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={isActive(pathname, i.href) ? 'font-medium text-stone-900' : 'hover:text-stone-900'}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

/** Small dropdown that closes on outside click, Escape and navigation. */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

/** Shopkeepers on one of their shop pages: current shop ▾, lists their other shops. */
export function ShopSwitcher({ shops }: { shops: { _id: string; name: string }[] }) {
  const pathname = usePathname();
  const { open, setOpen, ref } = useDropdown();
  const current = shops.find((s) => pathname.startsWith(`/shops/${s._id}`));
  if (!current) return null;
  return (
    <div ref={ref} className="relative hidden sm:block">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1 text-sm hover:bg-stone-50"
      >
        <span className="max-w-48 truncate">{current.name}</span> <span className="text-stone-400">▾</span>
      </button>
      {open && (
        <div className="absolute left-0 top-10 z-30 w-64 rounded-xl border border-stone-200 bg-white p-1.5 text-sm shadow-lg">
          {shops.map((s) => (
            <Link key={s._id} href={`/shops/${s._id}`} className={`${menuItem} ${s._id === current._id ? 'font-medium text-emerald-800' : ''}`}>
              {s._id === current._id ? '✓ ' : ''}
              {s.name}
            </Link>
          ))}
          <div className="my-1 border-t border-stone-100" />
          <Link href="/shops" className={`${menuItem} text-stone-600`}>
            All my shops
          </Link>
        </div>
      )}
    </div>
  );
}

/** Avatar button and menu: who you are, nav (phone), Switch persona, database, Log out. */
export function UserMenu({
  name,
  initials,
  subtitle,
  avatarTone,
  badge,
  nav,
  database,
  logout,
}: {
  name: string;
  initials: string;
  subtitle: string;
  avatarTone: string;
  badge?: ReactNode;
  nav: NavItem[];
  database: ReactNode;
  logout: () => Promise<void>;
}) {
  const { open, setOpen, ref } = useDropdown();
  return (
    <div ref={ref} className="relative ml-auto">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Account menu"
        className={`flex items-center gap-2 rounded-full border px-2 py-1 text-sm ${open ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-stone-300 hover:bg-stone-50'}`}
      >
        <span className={`grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold text-white ${avatarTone}`}>{initials}</span>
        <span className="hidden max-w-40 truncate sm:inline">{name}</span>
        {badge}
        <span className="text-stone-400">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-64 rounded-xl border border-stone-200 bg-white p-1.5 text-sm shadow-lg">
          <div className="px-3 py-2">
            <div className="font-medium">{name}</div>
            <div className="text-xs text-stone-500">{subtitle}</div>
          </div>
          <div className="my-1 border-t border-stone-100" />
          {nav.map((i) => (
            <Link key={i.href} href={i.href} className={`${menuItem} md:hidden`}>
              {i.icon} {i.label}
            </Link>
          ))}
          <Link href="/login" className={menuItem}>
            🔁 Switch persona
          </Link>
          <div className="my-1 border-t border-stone-100" />
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-stone-500">Database {database}</div>
          <form action={logout}>
            <button className={`${menuItem} text-stone-600`}>Log out</button>
          </form>
        </div>
      )}
    </div>
  );
}
