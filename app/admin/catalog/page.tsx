import Link from 'next/link';
import { createGlobalProduct, deleteGlobalProduct, importSeedCatalog, updateGlobalProduct } from '../../actions';
import { ProductFields } from '@/components/ProductFields';
import { Badge, btn, btnGhost, ErrorBanner, input, menuItem, MoreMenu, Panel, rupees } from '@/components/ui';
import { askedForAcrossShops } from '@/lib/analytics';
import { requireSuperAdmin } from '@/lib/auth';
import { CATEGORIES } from '@/lib/categories';
import { cols } from '@/lib/db';
import { displayName, rank } from '@/lib/match';

type Search = { error?: string; q?: string; cat?: string; stocked?: string; p?: string; add?: string; name?: string; edit?: string };

/** Global catalog: categories · product list · details of the product you clicked. */
export default async function CatalogPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const { products, listings, shops, misses } = await cols();
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [all, allShops, shopOnly, used, recentMisses] = await Promise.all([
    products.find({ shopId: null }, { sort: { category: 1, name: 1 } }),
    shops.find({}, { sort: { name: 1 } }),
    products.count({ shopId: { $ne: null } }),
    listings.find({}),
    misses.find({}, { sort: { at: -1 }, limit: 2000 }),
  ]);
  const shopName = new Map(allShops.map((s) => [s._id, s.name]));
  const stockedBy = new Map<string, typeof used>();
  for (const l of used) stockedBy.set(l.productId, [...(stockedBy.get(l.productId) ?? []), l]);
  const asked = askedForAcrossShops(recentMisses.filter((m) => m.at >= weekAgo), all);
  const askedIds = new Set(asked.flatMap((a) => (a.product ? [a.product._id] : [])));

  const cat = (CATEGORIES as readonly string[]).includes(sp.cat ?? '') ? sp.cat! : null;
  const stocked = sp.stocked === 'yes' || sp.stocked === 'no' ? sp.stocked : 'any';
  const q = (sp.q ?? '').trim();
  let shown = q ? rank(q, all, 0.5, 200).map((r) => r.item) : all;
  if (cat) shown = shown.filter((p) => p.category === cat);
  if (stocked !== 'any') shown = shown.filter((p) => stockedBy.has(p._id) === (stocked === 'yes'));
  const selected = all.find((p) => p._id === sp.p) ?? shown[0] ?? null;
  const adding = sp.add === '1';
  const editing = !adding && sp.edit === '1' && selected;

  const keep = { ...(q ? { q } : {}), ...(cat ? { cat } : {}), ...(stocked !== 'any' ? { stocked } : {}) };
  const href = (p: Record<string, string | undefined>) => {
    const qs = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => Boolean(e[1])));
    return `/admin/catalog${qs.size ? `?${qs}` : ''}`;
  };
  const here = href({ ...keep, p: selected?._id, ...(adding ? { add: '1' } : {}), ...(editing ? { edit: '1' } : {}) });
  const backField = <input type="hidden" name="back" value={here} />;
  const nStocked = all.filter((p) => stockedBy.has(p._id)).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Global catalog</h1>
          <p className="text-sm text-stone-500">
            {all.length} products · {nStocked} stocked in at least one shop · {all.length - nStocked} not stocked anywhere. Shops also have {shopOnly} products of their own, which stay
            out of this list.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <MoreMenu label="More catalog actions" wide>
            <form action={importSeedCatalog}>
              <button className={menuItem}>
                Import seed catalog
                <span className="block text-xs text-stone-500">Adds products from seed/products.json that are missing</span>
              </button>
            </form>
          </MoreMenu>
          <Link href={href({ ...keep, add: '1' })} className={btn}>
            + Add product
          </Link>
        </div>
      </div>
      <div className="mt-3">
        <ErrorBanner error={sp.error} />
      </div>

      {asked.length > 0 && (
        <div className="mt-2 rounded-xl border border-violet-200 bg-violet-50/60 p-4">
          <h2 className="text-sm font-semibold text-violet-900">Callers asked for these, but the shop didn’t have them · last 7 days</h2>
          <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {asked.map((a, i) => (
              <li key={i} className="rounded-lg bg-white p-2.5">
                <b>{a.queries.map((x) => `“${x}”`).join(', ')}</b> ×{a.times}
                <div className="text-xs text-stone-500">
                  {a.shopIds.map((s) => shopName.get(s) ?? 'a shop').join(', ')} ·{' '}
                  {a.product ? (
                    <Link href={href({ ...keep, p: a.product._id })} className="text-violet-800 hover:underline">
                      in catalog: {displayName(a.product)}
                    </Link>
                  ) : (
                    <Link href={href({ ...keep, add: '1', name: a.queries[0] })} className="text-violet-800 hover:underline">
                      not in catalog: + Add
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-[180px_1fr_340px]">
        <nav aria-label="Categories" className="-mx-4 flex gap-1 overflow-x-auto px-4 text-sm lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {[null, ...CATEGORIES].map((c) => {
            const n = c ? all.filter((p) => p.category === c).length : all.length;
            if (c && n === 0) return null;
            const on = c === cat;
            return (
              <Link
                key={c ?? 'all'}
                href={href({ ...keep, cat: c ?? undefined })}
                aria-current={on ? 'true' : undefined}
                className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 lg:flex lg:justify-between lg:gap-2 lg:whitespace-normal ${on ? 'bg-emerald-50 font-medium text-emerald-900' : 'text-stone-600 hover:bg-stone-100'}`}
              >
                {c ?? 'All'} <span className="text-stone-400">{n}</span>
              </Link>
            );
          })}
        </nav>

        <Panel className="min-w-0 overflow-hidden">
          <form className="flex flex-wrap gap-2 border-b border-stone-100 p-3">
            {cat && <input type="hidden" name="cat" value={cat} />}
            <input name="q" defaultValue={q} placeholder="Search name, brand or other name (haalu)…" className={`${input} min-w-0 flex-1`} aria-label="Search the catalog" />
            <select name="stocked" defaultValue={stocked} className={input} aria-label="Stocked by shops">
              <option value="any">Any shop</option>
              <option value="yes">Stocked somewhere</option>
              <option value="no">Not stocked anywhere</option>
            </select>
            <button className={btnGhost}>Go</button>
          </form>
          {shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-500">No products.</p>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-stone-100 overflow-y-auto text-sm">
              {shown.map((p) => {
                const n = stockedBy.get(p._id)?.length ?? 0;
                const on = !adding && selected?._id === p._id;
                return (
                  <li key={p._id}>
                    <Link
                      href={href({ ...keep, p: p._id })}
                      aria-current={on ? 'true' : undefined}
                      className={`flex items-center gap-3 px-4 py-2.5 ${on ? 'bg-emerald-50 shadow-[inset_3px_0_0_0_theme(colors.emerald.600)]' : 'hover:bg-stone-50'}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{p.name}</span>{' '}
                        <span className="text-stone-500">{[p.brand, p.variant].filter(Boolean).join(' · ')}</span>{' '}
                        {askedIds.has(p._id) && <Badge tone="amber">asked for</Badge>}
                      </span>
                      <span className="tabular-nums">{rupees(p.mrp)}</span>
                      <span className="w-16 text-right">{n > 0 ? <Badge tone="green">{n} shop{n === 1 ? '' : 's'}</Badge> : <Badge>no shop</Badge>}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          {adding ? (
            <Panel className="border-emerald-200 p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold">New catalog product</h2>
                <Link href={href(keep)} className="text-stone-400 hover:text-stone-700" aria-label="Close">
                  ✕
                </Link>
              </div>
              <form action={createGlobalProduct} className="space-y-3" key={`${cat}-${sp.name}`}>
                {backField}
                <ProductFields defaults={{ category: cat ?? undefined, name: sp.name }} />
                <button className={`${btn} w-full`}>Add to catalog</button>
              </form>
              {cat && <p className="mt-2 text-xs text-stone-400">Category is pre-set to the one you’re viewing.</p>}
            </Panel>
          ) : selected ? (
            <Panel className="overflow-hidden border-2 border-emerald-600">
              <div className="flex items-center gap-2 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
                <span className="hidden lg:inline">◀</span> Details of the product you clicked
              </div>
              <div className="p-4">
                {editing ? (
                  <form action={updateGlobalProduct} className="space-y-3" key={selected._id}>
                    {backField}
                    <input type="hidden" name="productId" value={selected._id} />
                    <ProductFields defaults={selected} />
                    <div className="flex gap-2">
                      <button className={btn}>Save changes</button>
                      <Link href={href({ ...keep, p: selected._id })} className={btnGhost}>
                        Cancel
                      </Link>
                    </div>
                    <p className="text-xs text-stone-400">Shops that stock it see the change straight away; their prices stay as they are.</p>
                  </form>
                ) : (
                  <ProductDetails
                    product={selected}
                    shops={(stockedBy.get(selected._id) ?? []).map((l) => ({ name: shopName.get(l.shopId) ?? 'A shop', price: l.price, qty: l.qty }))}
                    editHref={href({ ...keep, p: selected._id, edit: '1' })}
                    backField={backField}
                  />
                )}
              </div>
            </Panel>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function ProductDetails({
  product: p,
  shops,
  editHref,
  backField,
}: {
  product: { _id: string; name: string; brand?: string; variant?: string; category: string; mrp?: number; aliases: string[] };
  shops: { name: string; price: number | null; qty: number | null }[];
  editHref: string;
  backField: React.ReactNode;
}) {
  const n = shops.length;
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs text-stone-500">{p.category}</div>
          <h2 className="text-lg font-semibold">{displayName(p)}</h2>
          <div className="text-sm text-stone-600">MRP {rupees(p.mrp)}</div>
        </div>
        <Link href={editHref} className={`${btnGhost} py-1 text-xs`}>
          Edit
        </Link>
      </div>
      <h3 className="mb-1 mt-4 text-xs font-semibold uppercase text-stone-500">Callers can also say</h3>
      <div className="flex flex-wrap gap-1">
        {p.aliases.length ? p.aliases.map((a) => <Badge key={a}>{a}</Badge>) : <span className="text-sm text-stone-400">nothing yet</span>}
      </div>
      <h3 className="mb-1 mt-4 text-xs font-semibold uppercase text-stone-500">{n ? `Stocked by ${n} shop${n > 1 ? 's' : ''}` : 'Not stocked by any shop'}</h3>
      {n ? (
        <ul className="divide-y divide-stone-100 text-sm">
          {shops.map((s, i) => (
            <li key={i} className="flex justify-between gap-2 py-1.5">
              <span>{s.name}</span>
              <span className="text-stone-500">
                {rupees(s.price)} · {s.qty === null ? 'not tracked' : s.qty <= 0 ? 'out of stock' : `${s.qty} in stock`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">No shop sells this yet.</p>
      )}
      <div className="mt-5 border-t border-stone-100 pt-3">
        {n ? (
          <p className="text-xs text-stone-400">To delete it from the catalog, {n === 1 ? 'that shop has' : `those ${n} shops have`} to remove it first.</p>
        ) : (
          <form action={deleteGlobalProduct}>
            {backField}
            <input type="hidden" name="productId" value={p._id} />
            <button className="rounded-md px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50">Delete from catalog</button>
          </form>
        )}
      </div>
    </>
  );
}
