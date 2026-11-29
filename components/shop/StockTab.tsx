import Link from 'next/link';
import { addListingFromCatalog, createShopProduct, removeListing, updateListing } from '@/app/actions';
import { ProductFields } from '@/components/ProductFields';
import { Badge, btn, btnGhost, chip, input, menuItem, MoreMenu, Panel, rupees } from '@/components/ui';
import { displayName, score } from '@/lib/match';
import type { DemandMiss, Listing, Product } from '@/lib/types';
import { AutoSaveForm, Saving } from './forms';
import { ShopForm } from './ShopForm';

export const LOW_STOCK = 5;
export type StockShow = 'all' | 'low' | 'untracked';
export type AddMode = 'catalog' | 'own' | null;

const level = (qty: number | null) => (qty === null ? 'untracked' : qty <= 0 ? 'out' : qty <= LOW_STOCK ? 'low' : 'ok');

/** Stock tab: inline price/stock editing, filters, and one "+ Add product" box with two sources. */
export function StockTab({
  shopId,
  rows,
  picks,
  misses,
  q,
  filter,
  show,
  add,
  href,
  back,
}: {
  shopId: string;
  rows: { l: Listing; p: Product }[];
  picks: Product[];
  misses: DemandMiss[];
  q: string;
  filter: string;
  show: StockShow;
  add: AddMode;
  href: (p: Record<string, string>) => string;
  back: string;
}) {
  const f = filter.trim().toLowerCase();
  const shown = rows.filter(({ l, p }) => {
    if (show === 'low' && !['out', 'low'].includes(level(l.qty))) return false;
    if (show === 'untracked' && l.qty !== null) return false;
    return !f || displayName(p).toLowerCase().includes(f) || score(f, p) >= 0.5;
  });
  const keep = { tab: 'stock', ...(filter ? { f: filter } : {}), ...(show !== 'all' ? { show } : {}) };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form className="w-full sm:w-72">
          <input type="hidden" name="tab" value="stock" />
          {show !== 'all' && <input type="hidden" name="show" value={show} />}
          <input name="f" defaultValue={filter} placeholder={`Filter ${rows.length} items… (milk, atta)`} className={`${input} w-full`} aria-label="Filter items" />
        </form>
        <div className="flex gap-1">
          {(
            [
              ['all', 'All'],
              ['low', 'Out / low'],
              ['untracked', 'Not tracked'],
            ] as const
          ).map(([k, label]) => (
            <Link key={k} href={href({ ...keep, show: k === 'all' ? '' : k })} className={chip(show === k)}>
              {label}
            </Link>
          ))}
        </div>
        {add ? (
          <Link href={href(keep)} className={`${btnGhost} ml-auto`}>
            Close
          </Link>
        ) : (
          <Link href={href({ ...keep, add: 'catalog' })} className={`${btn} ml-auto`}>
            + Add product
          </Link>
        )}
      </div>

      {add && <AddBox shopId={shopId} picks={picks} misses={misses} q={q} add={add} href={href} keep={keep} back={back} />}

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500">
          Nothing listed yet. Calls will still take orders, marked “availability not checked”.
        </p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-stone-500">No items match.</p>
      ) : (
        <Panel className="overflow-visible">
          <div className="grid grid-cols-[1fr_4rem_5.75rem_1.75rem] sm:grid-cols-[1fr_5.5rem_6.5rem_2rem] items-center gap-x-2 border-b border-stone-100 bg-stone-50 px-3 py-2 sm:px-4 text-xs uppercase text-stone-500">
            <span>Product</span>
            <span>Price ₹</span>
            <span>Stock</span>
            <span />
          </div>
          <div className="divide-y divide-stone-100">
            {shown.map(({ l, p }, i) => {
              const lv = level(l.qty);
              const newGroup = i === 0 || shown[i - 1].p.category !== p.category;
              return (
                <div key={l._id}>
                  {newGroup && <div className="bg-stone-50/60 px-4 py-1.5 text-xs font-semibold text-stone-500">{p.category}</div>}
                  <div className="grid grid-cols-[1fr_4rem_5.75rem_1.75rem] sm:grid-cols-[1fr_5.5rem_6.5rem_2rem] items-center gap-x-2 px-3 py-2 text-sm sm:px-4">
                    <AutoSaveForm action={updateListing} className="contents">
                      <input type="hidden" name="shopId" value={shopId} />
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="listingId" value={l._id} />
                      <span className="min-w-0">
                        <span className="font-medium">{displayName(p)}</span>{' '}
                        {lv === 'out' && <Badge tone="red">out</Badge>}
                        {lv === 'low' && <Badge tone="amber">low</Badge>}
                        {p.shopId && <Badge tone="amber">shop only</Badge>} <Saving />
                      </span>
                      <input name="price" type="number" min="0" step="0.5" defaultValue={l.price ?? ''} className={`${input} w-full`} aria-label={`Price of ${displayName(p)}`} />
                      <input
                        name="qty"
                        type="number"
                        min="0"
                        step="1"
                        defaultValue={l.qty ?? ''}
                        placeholder="not tracked"
                        className={`${input} w-full placeholder:text-xs ${lv === 'out' ? 'border-red-300' : ''}`}
                        aria-label={`Stock of ${displayName(p)}`}
                      />
                    </AutoSaveForm>
                    <MoreMenu label={`More for ${displayName(p)}`}>
                      <ShopForm action={removeListing} shopId={shopId} back={back}>
                        <input type="hidden" name="listingId" value={l._id} />
                        <button className={`${menuItem} text-red-700`}>Remove from shop</button>
                      </ShopForm>
                    </MoreMenu>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="border-t border-stone-100 px-4 py-2 text-xs text-stone-500">Edits save when you leave the field (or press Enter). Blank stock = not tracked.</p>
        </Panel>
      )}
    </div>
  );
}

function AddBox({
  shopId,
  picks,
  misses,
  q,
  add,
  href,
  keep,
  back,
}: {
  shopId: string;
  picks: Product[];
  misses: DemandMiss[];
  q: string;
  add: 'catalog' | 'own';
  href: (p: Record<string, string>) => string;
  keep: Record<string, string>;
  back: string;
}) {
  const asked = (p: Product) => misses.filter((m) => score(m.query, p) >= 1).length;
  const tab = (on: boolean) => `-mb-px border-b-2 pb-1 ${on ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-stone-500 hover:text-stone-700'}`;
  return (
    <Panel className="mb-4 border-emerald-200 p-4">
      <div className="mb-3 flex gap-4 border-b border-stone-100 text-sm font-medium">
        <Link href={href({ ...keep, add: 'catalog', ...(q ? { q } : {}) })} className={tab(add === 'catalog')}>
          From global catalog
        </Link>
        <Link href={href({ ...keep, add: 'own' })} className={tab(add === 'own')}>
          Your own product
        </Link>
      </div>
      {add === 'catalog' ? (
        <>
          <form className="flex gap-2">
            {Object.entries({ ...keep, add: 'catalog' }).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <input name="q" defaultValue={q} placeholder="Search the catalog, e.g. milk, atta, haalu" className={`${input} flex-1`} autoFocus />
            <button className={btnGhost}>Search</button>
          </form>
          {q && picks.length === 0 && (
            <p className="mt-2 text-sm text-stone-500">
              Not in the catalog.{' '}
              <Link href={href({ ...keep, add: 'own' })} className="text-emerald-700 hover:text-emerald-900">
                Add it as your own product
              </Link>
              .
            </p>
          )}
          <ul className="mt-2 divide-y divide-stone-100">
            {picks.map((p) => {
              const n = asked(p);
              return (
                <li key={p._id} className="py-2">
                  <ShopForm action={addListingFromCatalog} shopId={shopId} back={back} className="flex flex-wrap items-center gap-2 text-sm">
                    <input type="hidden" name="productId" value={p._id} />
                    <span className="min-w-0 flex-1 font-medium">
                      {displayName(p)} <span className="font-normal text-stone-400">{rupees(p.mrp)}</span> {n > 0 && <Badge tone="amber">asked for {n}× this week</Badge>}
                    </span>
                    <input name="price" type="number" min="0" step="0.5" placeholder="₹ (MRP)" className={`${input} w-24`} aria-label="Your price" />
                    <input name="qty" type="number" min="0" step="1" placeholder="qty" className={`${input} w-20`} aria-label="Stock" />
                    <button className={btn}>Add</button>
                  </ShopForm>
                </li>
              );
            })}
          </ul>
          {!q && <p className="mt-2 text-xs text-stone-500">Not in the catalog? Switch to “Your own product”: only this shop sees it.</p>}
        </>
      ) : (
        <ShopForm action={createShopProduct} shopId={shopId} back={back} className="space-y-3">
          <p className="text-xs text-stone-500">Only this shop sees it; it does not go into the global catalog.</p>
          <ProductFields withStock />
          <button className={btn}>Add product</button>
        </ShopForm>
      )}
    </Panel>
  );
}
