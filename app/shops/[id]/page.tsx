import { notFound } from 'next/navigation';
import {
  addListingFromCatalog,
  addShopAdmin,
  createShopProduct,
  removeListing,
  removeShopAdmin,
  updateListing,
} from '../../actions';
import { CallPanel } from '@/components/CallPanel';
import { ProductFields } from '@/components/ProductFields';
import { AnalyticsCard } from '@/components/shop/AnalyticsCard';
import { CustomersCard } from '@/components/shop/CustomersCard';
import { OrdersCard } from '@/components/shop/OrdersCard';
import { Badge, btn, btnDanger, btnGhost, Card, ErrorBanner, input, rupees, StockBadge } from '@/components/ui';
import { agoraConfig, voiceLanguageOptions } from '@/lib/agent';
import { requireShopAdmin } from '@/lib/auth';
import { cols } from '@/lib/db';
import { displayName, rank } from '@/lib/match';

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; q?: string }>;
}) {
  const { id } = await params;
  await requireShopAdmin(id);
  const { error, q } = await searchParams;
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

  // Catalog picker: global products not yet listed here.
  const listedIds = new Set(ls.map((l) => l.productId));
  const globals = (await products.find({ shopId: null })).filter((p) => !listedIds.has(p._id));
  const picks = q ? rank(q, globals, 0.5, 8).map((r) => r.item) : [];
  const voice = agoraConfig().configured;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{shop.name}</h1>
        <p className="text-sm text-stone-600">{shop.address}</p>
      </div>
      <ErrorBanner error={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <OrdersCard shopId={id} orders={allOrders} />
        <Card title="Shop assistant">
          <p className="mb-3 text-sm text-stone-600">
            Say “received 150 packets of milk biscuits”, “list my orders” (then “packed” after each), or “how did we do today?”.
          </p>
          <CallPanel shopId={id} kind="shopkeeper" voiceConfigured={voice} languages={voiceLanguageOptions()} />
        </Card>
      </div>

      <AnalyticsCard orders={allOrders} misses={shopMisses} />
      <CustomersCard shop={shop} customers={shopCustomers} />

      <Card title={`Inventory (${rows.length})`}>
        {rows.length === 0 ? (
          <p className="text-sm text-stone-500">Nothing listed yet. Calls will still take orders, marked “availability not checked”.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-stone-500">
                <tr>
                  <th className="py-2">Product</th>
                  <th>Source</th>
                  <th>Stock</th>
                  <th>Price ₹ · Qty (blank = not tracked)</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map(({ l, p }) => (
                  <tr key={l._id}>
                    <td className="py-2">
                      <div className="font-medium">{displayName(p)}</div>
                      <div className="text-xs text-stone-500">{p.category}</div>
                    </td>
                    <td>{p.shopId ? <Badge tone="amber">shop only</Badge> : <Badge>catalog</Badge>}</td>
                    <td>
                      <StockBadge qty={l.qty} />
                    </td>
                    <td>
                      <form action={updateListing} className="flex gap-1">
                        <input type="hidden" name="shopId" value={id} />
                        <input type="hidden" name="listingId" value={l._id} />
                        <input name="price" type="number" min="0" step="0.5" defaultValue={l.price ?? ''} className={`${input} w-20`} />
                        <input name="qty" type="number" min="0" step="1" defaultValue={l.qty ?? ''} className={`${input} w-20`} />
                        <button className={btnGhost}>Save</button>
                      </form>
                    </td>
                    <td className="text-right">
                      <form action={removeListing}>
                        <input type="hidden" name="shopId" value={id} />
                        <input type="hidden" name="listingId" value={l._id} />
                        <button className={btnDanger}>Remove</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Add from the global catalog">
          <form className="mb-3 flex gap-2">
            <input name="q" defaultValue={q} placeholder="Search, e.g. milk, atta, haalu" className={`${input} flex-1`} />
            <button className={btnGhost}>Search</button>
          </form>
          {q && picks.length === 0 && (
            <p className="text-sm text-stone-500">Not in the catalog. Add it as your own product on the right.</p>
          )}
          <ul className="divide-y divide-stone-100">
            {picks.map((p) => (
              <li key={p._id} className="py-2">
                <form action={addListingFromCatalog} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="shopId" value={id} />
                  <input type="hidden" name="productId" value={p._id} />
                  <span className="flex-1 font-medium">
                    {displayName(p)} <span className="text-stone-400">{rupees(p.mrp)}</span>
                  </span>
                  <input name="price" type="number" min="0" step="0.5" placeholder="₹" className={`${input} w-20`} />
                  <input name="qty" type="number" min="0" step="1" placeholder="qty" className={`${input} w-20`} />
                  <button className={btn}>Add</button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Add your own product">
          <p className="mb-3 text-xs text-stone-500">Only this shop sees it; it does not go into the global catalog.</p>
          <form action={createShopProduct} className="space-y-3">
            <input type="hidden" name="shopId" value={id} />
            <ProductFields withStock />
            <button className={btn}>Add product</button>
          </form>
        </Card>
      </div>

      <Card title="Shop admins">
        <ul className="mb-4 divide-y divide-stone-100 text-sm">
          {admins.map((m) => (
            <li key={m._id} className="flex items-center justify-between py-2">
              <span>
                {m.email} <Badge>{m.role}</Badge>
              </span>
              <form action={removeShopAdmin}>
                <input type="hidden" name="shopId" value={id} />
                <input type="hidden" name="memberId" value={m._id} />
                <button className={btnDanger}>Remove</button>
              </form>
            </li>
          ))}
        </ul>
        <form action={addShopAdmin} className="flex gap-2">
          <input type="hidden" name="shopId" value={id} />
          <input name="email" type="email" required placeholder="admin@email.com" className={`${input} flex-1`} />
          <button className={btn}>Add admin</button>
        </form>
        <p className="mt-2 text-xs text-stone-500">They get access when they sign in with that email.</p>
      </Card>
    </div>
  );
}
