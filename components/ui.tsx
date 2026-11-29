import type { ReactNode } from 'react';

export const btn = 'inline-flex items-center justify-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50';
export const btnGhost = 'inline-flex items-center justify-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-100 disabled:opacity-50';
export const btnRow = 'flex w-full items-center justify-between gap-3 rounded-md border border-stone-300 bg-white px-3 py-2 text-left text-sm font-medium hover:bg-stone-100';
export const btnDanger = 'inline-flex items-center rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50';
export const input = 'rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600';

export function Card({ title, children, action }: { title?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function ErrorBanner({ error }: { error?: string }) {
  if (!error) return null;
  return <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>;
}

export function Badge({ children, tone = 'stone' }: { children: ReactNode; tone?: 'stone' | 'green' | 'amber' | 'red' | 'blue' }) {
  const tones = {
    stone: 'bg-stone-100 text-stone-700',
    green: 'bg-emerald-50 text-emerald-800',
    amber: 'bg-amber-50 text-amber-800',
    red: 'bg-red-50 text-red-700',
    blue: 'bg-sky-50 text-sky-800',
  };
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function StockBadge({ qty }: { qty: number | null }) {
  if (qty === null) return <Badge tone="blue">not tracked</Badge>;
  if (qty <= 0) return <Badge tone="red">out of stock</Badge>;
  return <Badge tone="green">{qty} in stock</Badge>;
}

export const rupees = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `₹${n.toLocaleString('en-IN')}`);

export const btnSm = 'inline-flex items-center justify-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-stone-100 disabled:opacity-50';
export const menuItem = 'block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-stone-100';

/** Two to three initials for an avatar. */
export const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, ' ')
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/** Round filter chip; `on` is the selected one. Works as a link or a button. */
export const chip = (on: boolean) =>
  `inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-sm ${on ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`;

/**
 * A "⋯" menu for secondary and destructive row actions. Built on <details>,
 * so it needs no client JS; it closes on the next render after an action.
 */
export function MoreMenu({ children, label = 'More actions', wide = false }: { children: ReactNode; label?: string; wide?: boolean }) {
  return (
    <details className="relative">
      <summary
        aria-label={label}
        title={label}
        className="grid h-7 w-7 cursor-pointer list-none place-items-center rounded-md text-stone-500 hover:bg-stone-100 [&::-webkit-details-marker]:hidden"
      >
        ⋯
      </summary>
      <div className={`absolute right-0 top-8 z-20 rounded-xl border border-stone-200 bg-white p-1.5 text-sm shadow-lg ${wide ? 'w-72' : 'w-48'}`}>
        {children}
      </div>
    </details>
  );
}

/** Plain white panel used across the redesigned pages (lighter than Card, no title row). */
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-stone-200 bg-white shadow-sm ${className}`}>{children}</div>;
}
