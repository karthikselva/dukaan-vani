import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OpenAssistantButton } from '@/components/shop/Assistant';
import { CustomersTab } from '@/components/shop/CustomersTab';
import { InsightsTab } from '@/components/shop/InsightsTab';
import { OrdersTab, type OrdersView } from '@/components/shop/OrdersTab';
import { SettingsTab } from '@/components/shop/SettingsTab';
import { LOW_STOCK, StockTab, type AddMode, type StockShow } from '@/components/shop/StockTab';
import { Badge, ErrorBanner } from '@/components/ui';
import { requireShopAdmin } from '@/lib/auth';
import { cols } from '@/lib/db';
import { rank } from '@/lib/match';

const TABS = ['orders', 'stock', 'customers', 'insights', 'settings'] as const;
type Tab = (typeof TABS)[number];
type Search = { tab?: string; error?: string; q?: string; add?: string; f?: string; show?: string; view?: string };

/** One shop, five tabs. The tab lives in the URL so server-action errors return to it. */
export default async function ShopPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  await requireShopAdmin(id);
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as Tab) : 'orders';

  const { shops, members, products, listings, orders, customers, misses } = await cols();
  const shop = await shops.findOne({ _id: id });
  if (!shop) notFound();

  const [ls, admins, allOrders, shopCustomers, shopMisses] = await Promise.all([
    listings.find({ shopId: id }),
    members.find({ shopId: id }, { sort: { role: -1, email: 1 } }),
    orders.find({ shopId: id }, { sort: { createdAt: -1 }, limit: 500 }),
    customers.find({ shopId: id }, { sort: { name: 1 } }),
    misses.find({ shopId: id }, { sort: { at: -1 }, limit: 500 }),
  ]);
  const listed = await products.find({ _id: { $in: ls.map((l) => l.productId) } });
  const byId = new Map(listed.map((p) => [p._id, p]));
  const rows = ls
    .map((l) => ({ l, p: byId.get(l.productId)! }))
    .filter((r) => r.p)
    .sort((a, b) => a.p.category.localeCompare(b.p.category) || a.p.name.localeCompare(b.p.name));

  // URL helpers: `href` builds a link on this page; `back` is where an action error returns.
  const href = (p: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([k, v]) => v && !(k === 'tab' && v === 'orders')));
    return `/shops/${id}${qs.size ? `?${qs}` : ''}`;
  };
  const { error, ...rest } = sp;
  void error;
  const back = href(Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v === 'string')) as Record<string, string>);

  const openCount = allOrders.filter((o) => o.status === 'placed' || o.status === 'confirmed').length;
  const outCount = ls.filter((l) => l.qty !== null && l.qty <= 0).length;
  const lowCount = ls.filter((l) => l.qty !== null && l.qty > 0 && l.qty <= LOW_STOCK).length;
  const tabLabel: Record<Tab, React.ReactNode> = {
    orders: <>Orders {openCount > 0 && <Badge tone="amber">{openCount}</Badge>}</>,
    stock: <>Stock {outCount > 0 ? <Badge tone="red">{outCount} out</Badge> : lowCount > 0 && <Badge tone="amber">{lowCount} low</Badge>}</>,
    customers: <>Customers {shopCustomers.length > 0 && <span className="text-xs text-stone-400">{shopCustomers.length}</span>}</>,
    insights: 'Insights',
    settings: 'Settings',
  };

  let stockProps = null;
  if (tab === 'stock') {
    const add: AddMode = sp.add === 'catalog' || sp.add === 'own' ? sp.add : null;
    const q = add === 'catalog' ? (sp.q ?? '').trim() : '';
    const listedIds = new Set(ls.map((l) => l.productId));
    const picks = q ? rank(q, (await products.find({ shopId: null })).filter((p) => !listedIds.has(p._id)), 0.5, 8).map((r) => r.item) : [];
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const show: StockShow = sp.show === 'low' || sp.show === 'untracked' ? sp.show : 'all';
    stockProps = { picks, q, add, show, misses: shopMisses.filter((m) => m.at >= weekAgo), filter: sp.f ?? '' };
  }

  return (
    <div className="pb-20 sm:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{shop.name}</h1>
          <p className="text-sm text-stone-500">
            {shop.address && `${shop.address} · `}
            <Link href={href({ tab: 'settings' })} className={shop.creditEnabled ? 'text-emerald-700' : 'text-stone-500'}>
              Credit {shop.creditEnabled ? 'on' : 'off'}
            </Link>
          </p>
        </div>
        <OpenAssistantButton />
      </div>

      <div className="sticky top-0 z-10 -mx-4 mt-4 overflow-x-auto border-b border-stone-200 bg-stone-50/95 px-4 backdrop-blur">
        <nav role="tablist" aria-label="Shop sections" className="flex gap-5 text-sm font-medium text-stone-500">
          {TABS.map((t) => (
            <Link
              key={t}
              href={href({ tab: t })}
              role="tab"
              aria-selected={tab === t}
              className={`-mb-px flex items-center gap-1 whitespace-nowrap border-b-2 py-3 ${tab === t ? 'border-emerald-700 text-emerald-800' : 'border-transparent hover:text-stone-700'}`}
            >
              {tabLabel[t]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="pt-5">
        <ErrorBanner error={sp.error} />
        {tab === 'orders' && (
          <OrdersTab shopId={id} orders={allOrders} view={(['today', 'all'].includes(sp.view ?? '') ? sp.view : 'open') as OrdersView} href={href} back={back} />
        )}
        {tab === 'stock' && stockProps && <StockTab shopId={id} rows={rows} href={href} back={back} {...stockProps} />}
        {tab === 'customers' && <CustomersTab shop={shop} customers={shopCustomers} back={back} />}
        {tab === 'insights' && <InsightsTab orders={allOrders} misses={shopMisses} href={href} />}
        {tab === 'settings' && <SettingsTab shop={shop} admins={admins} back={back} />}
      </div>
    </div>
  );
}
