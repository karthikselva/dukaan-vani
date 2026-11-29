'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LanguageOption } from '@/lib/languages';
import type { OrderLine } from '@/lib/types';
import { Badge, btn, btnGhost, input, Panel, rupees } from '../ui';
import { Bubble, LanguageSelect, LiveDot, Notice, ToolLog, Transcript } from './bits';
import { useCall, type Call, type Snapshot } from './useCall';

type Match = { item_id: string; name: string; price_rupees: number | null; stock: string; can_order: boolean };
type Who = { name: string; credit: number | null };
type Msg = { from: 'me' | 'shop'; body: ReactNode };

/**
 * The customer's call to one shop: before the call → on the call (chat or
 * voice transcript) → order placed. The cart column appears once the call starts.
 */
export function CustomerCall({
  shopId,
  shopName,
  registered,
  voiceConfigured,
  languages,
  defaultLanguage,
  strip,
  menu,
}: {
  shopId: string;
  shopName: string;
  registered: boolean;
  voiceConfigured: boolean;
  languages: LanguageOption[];
  defaultLanguage?: string;
  strip: ReactNode;
  menu: ReactNode;
}) {
  const call = useCall({ shopId, kind: 'customer', languages, defaultLanguage });
  const [who, setWho] = useState<Who | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [useCredit, setUseCredit] = useState(false);
  const [name, setName] = useState('');
  const { status, mode, snap } = call;
  const order = snap?.order ?? null;
  const onCall = status === 'live' || status === 'starting';
  const say = (m: Msg) => setMsgs((xs) => [...xs, m]);

  function start(m: 'voice' | 'text') {
    setWho(null);
    setMsgs([]);
    setUseCredit(false);
    void call.start(m);
  }

  async function again() {
    if (status === 'live') await call.end();
    call.reset();
  }

  async function place() {
    const r = await call.tool('place_order', { customer_name: name, use_credit: useCredit });
    if (!r?.placed) say({ from: 'shop', body: String(r?.reason ?? 'Not placed') });
    // A text call has no agent to hang up, so placing the order ends it (then the order screen shows).
    else await call.end();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="min-w-0 space-y-4">
        {strip}
        {call.error && <Notice tone="red">{call.error}</Notice>}

        {/* The order screen only once the call is over; while on the call, a badge shows it was placed. */}
        {order && !onCall ? (
          <Panel className="p-6 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-100 text-2xl text-emerald-700">✓</div>
            <p className="mt-3 text-lg font-semibold">Order #{order.number} placed</p>
            <p className="text-sm text-stone-600">
              {shopName} will pack it. {order.payment === 'credit' ? 'On your account (credit).' : 'Pay on delivery.'}
              {order.needsConfirmation && ' The shop confirms it first.'}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button className={btn} onClick={again}>
                Call again
              </button>
              <Link href="/call" className={btnGhost}>
                Call another shop
              </Link>
            </div>
          </Panel>
        ) : onCall ? (
          <Panel className="flex min-h-80 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-4 py-3 text-sm">
              <LiveDot level={call.agentLevel} />
              <b>{status === 'starting' ? 'Connecting…' : `On call · ${mode}`}</b>
              {mode === 'voice' && status === 'live' && <span className="text-stone-500">{call.agentLevel > 5 ? 'shop speaking' : 'speak now'}</span>}
              {who ? (
                <Badge tone="green">
                  ✓ {who.name}
                  {who.credit !== null && `, credit left ${rupees(who.credit)}`}
                </Badge>
              ) : (
                snap?.call.customerId && <Badge tone="green">✓ verified</Badge>
              )}
              {order && <Badge tone="green">Order #{order.number} placed</Badge>}
              <span className="ml-auto flex gap-2">
                {mode === 'voice' && status === 'live' && (
                  <button className={`${btnGhost} py-1`} onClick={call.toggleMute}>
                    {call.muted ? 'Unmute' : 'Mute'}
                  </button>
                )}
                <button className={`${btnGhost} py-1 text-red-700`} onClick={call.end} disabled={status === 'starting'}>
                  End call
                </button>
              </span>
            </div>
            {mode === 'text' ? (
              <TextChat call={call} msgs={msgs} say={say} registered={registered} who={who} setWho={setWho} />
            ) : (
              <div className="flex-1 overflow-y-auto p-4">
                <Transcript lines={snap?.transcript ?? []} empty="Say hello. What you and the shop say appears here." />
              </div>
            )}
          </Panel>
        ) : (
          <Panel className="p-4">
            {status === 'ended' && (
              <div className="mb-3">
                <Notice tone="stone">Call ended without an order.</Notice>
              </div>
            )}
            <p className="mb-3 text-sm text-stone-600">Order from {shopName} by voice or by typing.</p>
            <div className="flex flex-wrap items-center gap-2">
              <LanguageSelect value={call.lang} onChange={call.setLang} languages={languages} disabled={!voiceConfigured} />
              <button className={btn} onClick={() => start('voice')} disabled={!voiceConfigured} title={voiceConfigured ? '' : 'Needs Agora keys in .env.local'}>
                🎙 Call by voice
              </button>
              <button className={btnGhost} onClick={() => start('text')}>
                ⌨ Type instead
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              {voiceConfigured ? '' : 'Voice needs Agora keys in .env.local; typing runs the same tools. '}
              Try: “My phrase is blue mango”, then “my usual”, “one Parle-G… that’s all, on my account.”
            </p>
          </Panel>
        )}

        <ToolLog snap={snap} />
      </section>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {snap && (onCall || order) && (
          <Cart snap={snap} who={who} text={mode === 'text'} live={status === 'live'} name={name} setName={setName} useCredit={useCredit} setUseCredit={setUseCredit} onPlace={place} />
        )}
        {menu}
      </aside>
    </div>
  );
}

function TextChat({
  call,
  msgs,
  say,
  registered,
  who,
  setWho,
}: {
  call: Call;
  msgs: Msg[];
  say: (m: Msg) => void;
  registered: boolean;
  who: Who | null;
  setWho: (w: Who) => void;
}) {
  // Registered callers start by saying their phrase; anyone can skip straight to ordering.
  const [phase, setPhase] = useState<'phrase' | 'item'>(registered ? 'phrase' : 'item');
  const [text, setText] = useState('');
  const [qty, setQty] = useState(1);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs.length]);

  async function add(args: Record<string, unknown>, n: number, label: string) {
    const r = await call.tool('add_to_order', { ...args, quantity: n });
    say({ from: 'shop', body: r?.added ? `Added ${n} × ${String(r.item ?? label)}` : String(r?.reason ?? 'Not added') });
  }

  const matchList = (ms: Match[], n: number) => (
    <div className="mt-2 space-y-1.5">
      {ms.map((m) => (
        <div key={m.item_id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-stone-800">
          <span>
            {m.name} · {rupees(m.price_rupees)} <Badge tone={m.can_order ? (m.stock.startsWith('in stock') ? 'green' : 'blue') : 'red'}>{m.stock}</Badge>
          </span>
          {m.can_order && (
            <button className={`${btn} py-1`} onClick={() => add({ item_id: m.item_id }, n, m.name)}>
              Add {n}
            </button>
          )}
        </div>
      ))}
    </div>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    setText('');
    if (phase === 'phrase') {
      say({ from: 'me', body: q });
      const r = await call.tool('verify_customer', { phrase: q });
      if (r?.verified) {
        setWho({ name: String(r.name), credit: (r.credit_available_rupees as number | null) ?? null });
        const usual = (r.usual_items as Match[] | undefined) ?? [];
        say({
          from: 'shop',
          body: (
            <>
              Welcome back, {String(r.name)}.{usual.length > 0 && ' Your usual:'}
              {usual.length > 0 && matchList(usual, 1)}
            </>
          ),
        });
        setPhase('item');
      } else {
        // The tool's own text is written for the voice agent; say it to the caller instead.
        const out = r?.attempts_left === 0 || (r && !('attempts_left' in r) && r.reason !== 'phrase is required');
        say({
          from: 'shop',
          body: out
            ? 'No more tries. You can still order: no credit, and the shop confirms the order.'
            : `That phrase didn’t match. Try again, or skip and order without it.${typeof r?.attempts_left === 'number' ? ` (${r.attempts_left} ${r.attempts_left === 1 ? 'try' : 'tries'} left)` : ''}`,
        });
        if (out) setPhase('item');
      }
      return;
    }
    const n = qty;
    say({ from: 'me', body: n > 1 ? `${q} × ${n}` : q });
    const r = await call.tool('search_products', { query: q });
    const ms = (r?.matches as Match[]) ?? [];
    const noInventory = Boolean(r?.shop_has_no_inventory);
    // r.instruction is written for the voice agent, so the chat uses its own words.
    say({
      from: 'shop',
      body: (
        <>
          {ms.length > 0 ? 'Here’s what I have:' : noInventory ? 'This shop’s stock list isn’t online yet, but I can still note it down.' : 'Sorry, I couldn’t find that here.'}
          {ms.length > 0 && matchList(ms, n)}
          {noInventory && (
            <div className="mt-2">
              <button className={`${btn} py-1`} onClick={() => add({ item_name: q }, n, q)}>
                Add “{q}” anyway (availability not checked)
              </button>
            </div>
          )}
        </>
      ),
    });
  }

  return (
    <>
      <div className="max-h-[28rem] flex-1 space-y-2 overflow-y-auto p-4">
        {msgs.length === 0 && (
          <p className="text-sm text-stone-400">
            {phase === 'phrase' ? 'The shop asks: “Who’s calling? Tell me your secret phrase.”' : 'Ask for what you need, e.g. “haalu”, “atta 5 kg”.'}
          </p>
        )}
        {msgs.map((m, i) => (
          <Bubble key={i} from={m.from}>
            {m.body}
          </Bubble>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="flex flex-wrap gap-2 border-t border-stone-100 p-3">
        {phase === 'phrase' ? (
          <>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Your secret phrase, e.g. blue mango" className={`${input} min-w-0 flex-1`} autoFocus aria-label="Secret phrase" />
            <button className={btn} disabled={!text.trim()}>
              Verify
            </button>
            <button type="button" className="px-2 text-sm text-stone-500 hover:text-stone-800" onClick={() => setPhase('item')}>
              Skip
            </button>
          </>
        ) : (
          <>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask for an item: haalu, atta 5 kg…" className={`${input} min-w-0 flex-1`} autoFocus aria-label="Item" />
            <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} className={`${input} w-16`} title="Quantity" aria-label="Quantity" />
            <button className={btn} disabled={!text.trim()}>
              Search
            </button>
            {!who && registered && (
              <button type="button" className="px-2 text-sm text-stone-500 hover:text-stone-800" onClick={() => setPhase('phrase')}>
                Say phrase
              </button>
            )}
          </>
        )}
      </form>
    </>
  );
}

function Cart({
  snap,
  who,
  text,
  live,
  name,
  setName,
  useCredit,
  setUseCredit,
  onPlace,
}: {
  snap: Snapshot;
  who: Who | null;
  text: boolean;
  live: boolean;
  name: string;
  setName: (s: string) => void;
  useCredit: boolean;
  setUseCredit: (b: boolean) => void;
  onPlace: () => void;
}) {
  const { order, call } = snap;
  const lines: OrderLine[] = order?.lines ?? call.cart;
  const total = order ? order.total : lines.every((l) => l.price !== null) ? lines.reduce((s, l) => s + (l.price ?? 0) * l.qty, 0) : null;
  return (
    <Panel className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{order ? `Order #${order.number}` : 'Your order'}</h2>
        {order ? <Badge tone="green">placed</Badge> : <span className="text-xs text-stone-500">{lines.length} item{lines.length === 1 ? '' : 's'}</span>}
      </div>
      {lines.length === 0 ? (
        <p className="text-sm text-stone-400">Nothing yet.</p>
      ) : (
        <>
          <ul className="space-y-1 text-sm">
            {lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>
                  {l.qty} × {l.name} {l.stock === 'not_checked' && <Badge tone="red">not checked</Badge>}
                  {l.stock === 'not_tracked' && <Badge tone="blue">stock not tracked</Badge>}
                </span>
                <span className="text-stone-500">{l.price === null ? '—' : rupees(l.price * l.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex justify-between border-t border-stone-100 pt-2 text-sm font-medium">
            <span>Total</span>
            <span>{rupees(total)}</span>
          </div>
        </>
      )}
      {!order && live && text && (
        <div className="mt-3 space-y-2">
          {who
            ? who.credit !== null && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} /> Put on my account (credit)
                </label>
              )
            : <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className={`${input} w-full`} aria-label="Your name" />}
          <button className={`${btn} w-full`} onClick={onPlace} disabled={lines.length === 0}>
            Place order
          </button>
        </div>
      )}
      {!order && live && !text && <p className="mt-3 text-xs text-stone-500">Say “that’s all” to place the order.</p>}
    </Panel>
  );
}

/** "What the shop has", folded, with a filter box. */
export function ShopMenu({ items }: { items: { name: string; price: number | null; qty: number | null }[] }) {
  const [f, setF] = useState('');
  const shown = items.filter((i) => i.name.toLowerCase().includes(f.trim().toLowerCase()));
  return (
    <details className="rounded-xl border border-stone-200 bg-white p-4 text-sm shadow-sm">
      <summary className="cursor-pointer font-medium">
        What the shop has <span className="font-normal text-stone-400">({items.length} items)</span>
      </summary>
      {items.length === 0 ? (
        <p className="mt-2 text-stone-500">No stock list online yet. Orders are taken as “availability not checked”.</p>
      ) : (
        <>
          <input value={f} onChange={(e) => setF(e.target.value)} placeholder="Filter…" className={`${input} mt-3 w-full`} aria-label="Filter the shop's items" />
          <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto">
            {shown.map((m) => (
              <li key={m.name} className="flex items-center justify-between gap-2">
                <span>
                  {m.name} <span className="text-stone-400">{rupees(m.price)}</span>
                </span>
                <span className={`text-xs ${m.qty === null ? 'text-sky-700' : m.qty <= 0 ? 'text-red-700' : 'text-stone-500'}`}>
                  {m.qty === null ? 'not tracked' : m.qty <= 0 ? 'out' : m.qty}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
