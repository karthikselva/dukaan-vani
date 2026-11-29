import Link from 'next/link';
import { registerAtShop } from '../actions';
import { CallPanel } from '@/components/CallPanel';
import { Badge, btnGhost, Card, StockBadge, rupees } from '@/components/ui';
import { agoraConfig, voiceLanguageOptions } from '@/lib/agent';
import { requireUser } from '@/lib/auth';
import { cols, isId } from '@/lib/db';
import { language } from '@/lib/languages';
import { displayName } from '@/lib/match';

/** The caller persona: pick any shop and simulate a phone order. */
export default async function CallPage({ searchParams }: { searchParams: Promise<{ shop?: string; error?: string }> }) {
  const user = await requireUser();
  const { shop: shopParam } = await searchParams;
  const { shops, listings, products, customers } = await cols();
  const all = await shops.find({}, { sort: { name: 1 } });
  const shop = isId(shopParam) ? all.find((s) => s._id === shopParam) : undefined;

  // Where this persona is a registered customer (test helper: shows their phrases).
  const mine = await customers.find({ email: user.email });
  const regAt = new Map(mine.map((c) => [c.shopId, c]));
  const me = shop ? regAt.get(shop._id) : undefined;

  let menu: { name: string; price: number | null; qty: number | null }[] = [];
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
            title={regAt.has(s._id) ? 'You are a registered customer here' : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${s._id === shop?._id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-300 bg-white hover:bg-stone-100'}`}
          >
            {regAt.has(s._id) && '✓ '}
            {s.name}
          </Link>
        ))}
      </div>
      {mine.length > 0 && !shop && (
        <p className="text-sm text-stone-600">✓ = shops where you are a registered customer (you have a secret phrase there).</p>
      )}
      {!shop ? (
        <p className="text-sm text-stone-500">Pick a shop to call.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card title={`Calling ${shop.name}`}>
            {me ? (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
                <div>
                  Your secret phrase here: <span className="font-mono text-base font-semibold text-emerald-900">“{me.phrase}”</span>
                </div>
                <div className="mt-1 text-xs text-emerald-900/70">
                  Say it when the agent asks, e.g. “my phrase is {me.phrase}”. Registered as {me.name}
                  {me.creditLimit !== null && shop.creditEnabled && ` · credit ${rupees(me.creditLimit)}, owes ${rupees(me.balance)}`}
                  {me.language && me.language !== 'en' && ` · prefers ${language(me.language).name}`}
                </div>
              </div>
            ) : (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                <p>
                  <Badge tone="amber">no secret phrase</Badge> You are not a registered customer of {shop.name}. You can still order: no credit,
                  and the shopkeeper confirms the order.
                </p>
                {mine.length > 0 && (
                  <p className="mt-1 text-xs text-stone-600">
                    You have phrases at:{' '}
                    {mine.map((c, i) => (
                      <span key={c._id}>
                        {i > 0 && ', '}
                        {all.find((s) => s._id === c.shopId)?.name ?? 'another shop'} (“{c.phrase}”)
                      </span>
                    ))}
                  </p>
                )}
                <form action={registerAtShop} className="mt-2">
                  <input type="hidden" name="shopId" value={shop._id} />
                  <button className={btnGhost}>Register me here (testing)</button>
                </form>
              </div>
            )}
            {/* key resets the panel when switching shops */}
            <CallPanel
              key={shop._id}
              shopId={shop._id}
              kind="customer"
              voiceConfigured={agoraConfig().configured}
              languages={voiceLanguageOptions()}
              defaultLanguage={me?.language}
            />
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
      )}
    </div>
  );
}
