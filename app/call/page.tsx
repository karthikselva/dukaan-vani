import Link from 'next/link';
import { CallPanel } from '@/components/CallPanel';
import { Badge, Card, StockBadge, rupees } from '@/components/ui';
import { agoraConfig } from '@/lib/agent';
import { requireUser } from '@/lib/auth';
import { cols, isId } from '@/lib/db';
import { displayName } from '@/lib/match';

/** The caller persona: pick any shop and simulate a phone order. */
export default async function CallPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const user = await requireUser();
  const { shop: shopParam } = await searchParams;
  const { shops, listings, products, customers } = await cols();
  const all = await shops.find({}, { sort: { name: 1 } });
  const shop = isId(shopParam) ? all.find((s) => s._id === shopParam) : undefined;

  let menu: { name: string; price: number | null; qty: number | null }[] = [];
  // Test helper: if this persona is a customer of the shop, show their phrase.
  const me = shop ? await customers.findOne({ shopId: shop._id, email: user.email }) : null;
  if (shop) {
    const ls = await listings.find({ shopId: shop._id });
    const ps = new Map((await products.find({ _id: { $in: ls.map((l) => l.productId) } })).map((p) => [p._id, p]));
    menu = ls
      .filter((l) => ps.has(l.productId))
      .map((l) => ({ name: displayName(ps.get(l.productId)!), price: l.price, qty: l.qty }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Simulate a call</h1>
      <div className="flex flex-wrap gap-2">
        {all.map((s) => (
          <Link
            key={s._id}
            href={`/call?shop=${s._id}`}
            className={`rounded-full border px-3 py-1 text-sm ${s._id === shop?._id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-300 bg-white hover:bg-stone-100'}`}
          >
            {s.name}
          </Link>
        ))}
      </div>
      {!shop ? (
        <p className="text-sm text-stone-500">Pick a shop to call.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card title={`Calling ${shop.name}`}>
            {/* key resets the panel when switching shops */}
            <CallPanel key={shop._id} shopId={shop._id} kind="customer" voiceConfigured={agoraConfig().configured} />
          </Card>
          <div className="space-y-6">
          <Card title="Who you are at this shop">
            {me ? (
              <p className="text-sm">
                Registered as <b>{me.name}</b>. Secret phrase: <span className="font-mono">“{me.phrase}”</span>
                {me.creditLimit !== null && shop.creditEnabled && (
                  <span className="block text-stone-500">
                    Credit limit {rupees(me.creditLimit)}, owes {rupees(me.balance)}
                  </span>
                )}
              </p>
            ) : (
              <p className="text-sm text-stone-600">
                <Badge tone="amber">not registered</Badge> You can still order; the shopkeeper confirms it and there’s no credit.
              </p>
            )}
          </Card>
          <Card title="What the shop has (for reference)">
            {menu.length === 0 ? (
              <p className="text-sm text-stone-500">No inventory loaded. Orders are taken as “availability not checked”.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {menu.map((m) => (
                  <li key={m.name} className="flex items-center justify-between gap-2">
                    <span>
                      {m.name} <span className="text-stone-400">{rupees(m.price)}</span>
                    </span>
                    <StockBadge qty={m.qty} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          </div>
        </div>
      )}
    </div>
  );
}
