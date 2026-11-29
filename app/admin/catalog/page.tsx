import { createGlobalProduct, deleteGlobalProduct, importSeedCatalog } from '../../actions';
import { ProductFields } from '@/components/ProductFields';
import { btn, btnDanger, btnGhost, Card, ErrorBanner, input, rupees } from '@/components/ui';
import { requireSuperAdmin } from '@/lib/auth';
import { cols } from '@/lib/db';
import { rank } from '@/lib/match';

export default async function CatalogPage({ searchParams }: { searchParams: Promise<{ error?: string; q?: string }> }) {
  await requireSuperAdmin();
  const { error, q } = await searchParams;
  const { products, listings, shops } = await cols();
  const all = await products.find({ shopId: null }, { sort: { category: 1, name: 1 } });
  const shown = q ? rank(q, all, 0.5, 100).map((r) => r.item) : all;
  const [shopCount, shopOnly, used] = await Promise.all([
    shops.count({}),
    products.count({ shopId: { $ne: null } }),
    listings.find({}),
  ]);
  const usage = new Map<string, number>();
  for (const l of used) usage.set(l.productId, (usage.get(l.productId) ?? 0) + 1);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Global catalog</h1>
        <p className="text-sm text-stone-600">
          {all.length} global products shared by {shopCount} shops. Shops also have {shopOnly} products of their own, which stay out of this list.
        </p>
      </div>
      <ErrorBanner error={error} />
      <Card title="Add a product">
        <form action={createGlobalProduct} className="space-y-3">
          <ProductFields />
          <button className={btn}>Add to global catalog</button>
        </form>
      </Card>
      <Card
        title="Products"
        action={
          <div className="flex gap-2">
            <form className="flex gap-2">
              <input name="q" defaultValue={q} placeholder="Search…" className={input} />
            </form>
            <form action={importSeedCatalog}>
              <button className={btnGhost} title="Adds any products from seed/products.json that are missing">
                Import seed catalog
              </button>
            </form>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-stone-500">
              <tr>
                <th className="py-2">Product</th>
                <th>Size</th>
                <th>Category</th>
                <th>MRP</th>
                <th>Other names</th>
                <th>Shops</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {shown.map((p) => (
                <tr key={p._id}>
                  <td className="py-2">
                    <span className="font-medium">{p.name}</span>
                    {p.brand && <span className="text-stone-500"> · {p.brand}</span>}
                  </td>
                  <td>{p.variant}</td>
                  <td className="text-stone-600">{p.category}</td>
                  <td>{rupees(p.mrp)}</td>
                  <td className="max-w-56 truncate text-stone-500">{p.aliases.join(', ')}</td>
                  <td>{usage.get(p._id) ?? 0}</td>
                  <td className="text-right">
                    <form action={deleteGlobalProduct}>
                      <input type="hidden" name="productId" value={p._id} />
                      <button className={btnDanger}>Delete</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="py-6 text-center text-sm text-stone-500">No products.</p>}
        </div>
      </Card>
    </div>
  );
}
