import Link from 'next/link';
import { registerAtShop } from '../actions';
import { CustomerCall, ShopMenu } from '@/components/call/CustomerCall';
import { btnGhost, ErrorBanner, Panel, rupees } from '@/components/ui';
import { agoraConfig, voiceLanguageOptions } from '@/lib/agent';
import { requireUser } from '@/lib/auth';
import { cols, isId } from '@/lib/db';
import { language } from '@/lib/languages';
import { displayName } from '@/lib/match';
import type { Customer, Shop } from '@/lib/types';

/** The caller persona: /call lists shops; /call?shop=… is the call to one shop. */
export default async function CallPage({ searchParams }: { searchParams: Promise<{ shop?: string; error?: string }> }) {
  const user = await requireUser();
  const { shop: shopParam, error } = await searchParams;
  const { shops, listings, products, customers } = await cols();
  const all = await shops.find({}, { sort: { name: 1 } });
  const shop = isId(shopParam) ? all.find((s) => s._id === shopParam) : undefined;

  // Where this persona is a registered customer (test helper: shows their phrases).
  const mine = await customers.find({ email: user.email });
  const regAt = new Map(mine.map((c) => [c.shopId, c]));

  if (!shop) {
    const counts = new Map(await Promise.all(all.map(async (s) => [s._id, await listings.count({ shopId: s._id })] as const)));
    const yours = all.filter((s) => regAt.has(s._id));
    const others = all.filter((s) => !regAt.has(s._id));
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-2xl font-semibold">Which shop do you want to call?</h1>
        <p className="text-sm text-stone-500">
          {yours.length > 0 ? 'Shops where you’re a customer are first: they know you by your secret phrase.' : 'You can order from any shop; the shop confirms orders from new callers.'}
        </p>
        <ErrorBanner error={error} />
        {yours.length > 0 && <ShopList title="Your shops" shops={yours} regAt={regAt} counts={counts} />}
        {others.length > 0 && <ShopList title={yours.length > 0 ? 'Other shops' : 'Shops'} shops={others} regAt={regAt} counts={counts} />}
        {all.length === 0 && <p className="mt-6 text-sm text-stone-500">No shops yet.</p>}
      </div>
    );
  }

  const me = regAt.get(shop._id);
  const ls = await listings.find({ shopId: shop._id });
  const ps = new Map((await products.find({ _id: { $in: ls.map((l) => l.productId) } })).map((p) => [p._id, p]));
  const menu = ls
    .filter((l) => ps.has(l.productId))
    .map((l) => ({ name: displayName(ps.get(l.productId)!), price: l.price, qty: l.qty }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const strip = me ? (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
      <span className="text-emerald-900/70">Your phrase here:</span>
      <span className="font-mono font-semibold text-emerald-900">“{me.phrase}”</span>
      <span className="text-xs text-emerald-900/70">
        {credit(me, shop)}
        {me.language && me.language !== 'en' && ` · prefers ${language(me.language).name}`}
      </span>
    </div>
  ) : (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <b>No phrase here:</b> you can still order, with no credit, and the shop confirms it.
        </span>
        <form action={registerAtShop}>
          <input type="hidden" name="shopId" value={shop._id} />
          <button className={`${btnGhost} py-1 text-xs`}>Register me here (testing)</button>
        </form>
      </div>
      {mine.length > 0 && (
        <p className="mt-1 text-xs text-stone-600">
          Your phrases elsewhere: {mine.map((c) => `${all.find((s) => s._id === c.shopId)?.name ?? 'another shop'} (“${c.phrase}”)`).join(', ')}
        </p>
      )}
    </div>
  );

  return (
    <div>
      <Link href="/call" className="text-sm text-emerald-700 hover:text-emerald-900">
        ← All shops
      </Link>
      <div className="mb-4 mt-1">
        <h1 className="text-2xl font-semibold">{shop.name}</h1>
        {shop.address && <p className="text-sm text-stone-500">{shop.address}</p>}
      </div>
      <ErrorBanner error={error} />
      {/* key resets the call when switching shops */}
      <CustomerCall
        key={shop._id}
        shopId={shop._id}
        shopName={shop.name}
        registered={Boolean(me)}
        voiceConfigured={agoraConfig().configured}
        languages={voiceLanguageOptions()}
        defaultLanguage={me?.language}
        strip={strip}
        menu={<ShopMenu items={menu} />}
      />
    </div>
  );
}

function credit(c: Customer, shop: Shop) {
  if (!shop.creditEnabled || c.creditLimit === null) return c.balance > 0 ? `owes ${rupees(c.balance)}` : 'no credit';
  return `credit ${rupees(c.creditLimit)} · owes ${rupees(c.balance)}`;
}

function ShopList({ title, shops, regAt, counts }: { title: string; shops: Shop[]; regAt: Map<string, Customer>; counts: Map<string, number> }) {
  return (
    <>
      <h2 className="mb-2 mt-6 text-xs font-semibold uppercase text-stone-500">{title}</h2>
      <ul className="space-y-2">
        {shops.map((s) => {
          const me = regAt.get(s._id);
          return (
            <li key={s._id}>
              <Link href={`/call?shop=${s._id}`} className="block">
                <Panel className="flex items-center gap-3 p-4 transition hover:border-emerald-600">
                  <span className="text-2xl" aria-hidden>
                    🏪
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{s.name}</span>
                    {s.address && <span className="block text-sm text-stone-500">{s.address}</span>}
                    <span className="mt-0.5 block text-xs text-stone-500">
                      {me ? (
                        <>
                          Your phrase <span className="font-mono text-emerald-800">“{me.phrase}”</span> · {credit(me, s)}
                        </>
                      ) : (
                        'Not a customer yet: you can still order, the shop confirms it'
                      )}
                      {counts.get(s._id) === 0 && ' · stock list not online yet'}
                    </span>
                  </span>
                  <span className="whitespace-nowrap rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white">📞 Call</span>
                </Panel>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
