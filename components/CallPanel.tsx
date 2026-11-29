'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguageOption } from '@/lib/languages';
import type { CallSession, Order } from '@/lib/types';
import { Badge, btn, btnGhost, input, rupees } from './ui';

type Snapshot = { call: Omit<CallSession, 'token'>; order: Order | null; transcript: { role: 'user' | 'assistant'; text: string }[] };
type Tool = (n: string, a: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

/** Tools whose effects show on the shop page (stock, orders), so it re-renders after them. */
const PAGE_CHANGING = new Set(['update_stock', 'add_new_product', 'confirm_order', 'mark_fulfilled', 'cancel_order', 'place_order']);
type Match = { item_id: string; name: string; price_rupees: number | null; stock: string; can_order: boolean };
type Rtc = { leave: () => Promise<void>; mic: { setMuted: (m: boolean) => Promise<void>; close: () => void } };

/**
 * One simulated call. Voice: joins the Agora channel the agent is in. Text:
 * the buttons below call the same tools the voice agent uses. Either way the
 * cart, placed order and tool log come from the server.
 */
export function CallPanel({
  shopId,
  kind,
  voiceConfigured,
  languages,
  defaultLanguage = 'en',
}: {
  shopId: string;
  kind: 'customer' | 'shopkeeper';
  voiceConfigured: boolean;
  languages: LanguageOption[];
  defaultLanguage?: string;
}) {
  const [lang, setLang] = useState(languages.some((l) => l.code === defaultLanguage && l.available) ? defaultLanguage : 'en');
  const [callId, setCallId] = useState<string | null>(null);
  const [mode, setMode] = useState<'voice' | 'text'>('text');
  const [status, setStatus] = useState<'idle' | 'starting' | 'live' | 'ended'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [muted, setMuted] = useState(false);
  const [agentLevel, setAgentLevel] = useState(0);
  const rtc = useRef<Rtc | null>(null);
  const router = useRouter();
  const seenEvents = useRef(0);

  const refresh = useCallback(async (id: string) => {
    const r = await fetch(`/api/call/${id}`, { cache: 'no-store' });
    if (!r.ok) return;
    const data: Snapshot = await r.json();
    setSnap(data);
    // Re-render the server-rendered tables (stock, orders) when a tool changed them.
    const changed = data.call.events.slice(seenEvents.current).some((e) => PAGE_CHANGING.has(e.tool));
    seenEvents.current = data.call.events.length;
    if (changed) router.refresh();
  }, [router]);

  useEffect(() => {
    if (!callId || status !== 'live') return;
    const t = setInterval(() => refresh(callId), 1500);
    return () => clearInterval(t);
  }, [callId, status, refresh]);

  useEffect(() => () => void rtc.current?.leave(), []);

  async function start(m: 'voice' | 'text') {
    setError(null);
    setSnap(null);
    setMode(m);
    setStatus('starting');
    try {
      const r = await fetch('/api/call/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId, kind, mode: m, language: lang }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? 'Could not start the call');
      setCallId(data.callId);
      if (m === 'voice') await joinVoice(data);
      setStatus('live');
      seenEvents.current = 0;
      refresh(data.callId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('idle');
    }
  }

  async function joinVoice({ appId, channel, token, uid }: { appId: string; channel: string; token: string; uid: string }) {
    const AgoraRTC = (await import('agora-rtc-sdk-ng')).default;
    AgoraRTC.setLogLevel(3);
    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    client.on('user-published', async (user, mediaType) => {
      await client.subscribe(user, mediaType);
      if (mediaType === 'audio') user.audioTrack?.play();
    });
    client.enableAudioVolumeIndicator();
    client.on('volume-indicator', (vols) => {
      const agent = vols.find((v) => String(v.uid) !== uid);
      setAgentLevel(agent?.level ?? 0);
    });
    await client.join(appId, channel, token, Number(uid));
    const mic = await AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true, AGC: true });
    await client.publish([mic]);
    rtc.current = {
      mic,
      leave: async () => {
        mic.close();
        await client.leave();
      },
    };
  }

  async function end() {
    if (rtc.current) {
      await rtc.current.leave().catch(() => {});
      rtc.current = null;
    }
    if (callId) {
      await fetch(`/api/call/${callId}/end`, { method: 'POST' });
      await refresh(callId);
    }
    setStatus('ended');
    setAgentLevel(0);
  }

  async function tool(name: string, args: Record<string, unknown>) {
    if (!callId) return null;
    const r = await fetch(`/api/call/${callId}/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: name, args }),
    });
    const data = await r.json();
    await refresh(callId);
    if (!r.ok) setError(data.error);
    return data.result as Record<string, unknown>;
  }

  return (
    <div className="space-y-4">
      {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      {status === 'idle' || status === 'ended' ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className={input}
            aria-label="Call language"
            title="Language the agent listens and speaks in"
            disabled={!voiceConfigured}
          >
            {languages.map((l) => (
              <option key={l.code} value={l.code} disabled={!l.available}>
                {l.native === l.name ? l.name : `${l.native} · ${l.name}`}
                {l.available ? '' : ' (needs Sarvam key)'}
              </option>
            ))}
          </select>
          <button className={btn} onClick={() => start('voice')} disabled={!voiceConfigured} title={voiceConfigured ? '' : 'Needs Agora credentials in .env.local'}>
            🎙 Simulate call (voice)
          </button>
          <button className={btnGhost} onClick={() => start('text')}>
            ⌨ Simulate call (text)
          </button>
          {!voiceConfigured && <p className="w-full text-xs text-stone-500">Voice needs Agora keys in .env.local. Text runs the same tools.</p>}
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <span className="relative flex h-3 w-3">
            <span
              className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"
              style={{ transform: `scale(${1 + Math.min(agentLevel, 100) / 40})` }}
            />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-600" />
          </span>
          <span className="text-sm font-medium">
            {status === 'starting' ? 'Connecting…' : mode === 'voice' ? (agentLevel > 5 ? 'Agent speaking' : 'On call, speak now') : 'Text simulation'}
          </span>
          {mode === 'voice' && status === 'live' && (
            <button
              className={btnGhost}
              onClick={async () => {
                await rtc.current?.mic.setMuted(!muted);
                setMuted(!muted);
              }}
            >
              {muted ? 'Unmute' : 'Mute'}
            </button>
          )}
          <button className={`${btnGhost} ml-auto`} onClick={end} disabled={status === 'starting'}>
            End call
          </button>
        </div>
      )}

      {status === 'live' && mode === 'text' && kind === 'customer' && <CustomerTextControls tool={tool} placed={Boolean(snap?.order)} />}
      {status === 'live' && mode === 'text' && kind === 'shopkeeper' && <ShopkeeperTextControls tool={tool} />}
      {status === 'live' && mode === 'voice' && (
        <p className="text-xs text-stone-500">
          {kind === 'customer'
            ? 'Try: “My phrase is blue mango” (Priya at Ravi Stores), then “my usual”, “one Parle-G… that’s all, on my account.”'
            : 'Try: “Received 150 packets of Milk Bikis 100 gram”, “List my orders” then “packed”, or “How did we do today?”'}
        </p>
      )}

      {snap && mode === 'voice' && <Transcript lines={snap.transcript} />}
      {snap && kind === 'customer' && <CartView snap={snap} />}
      {snap && <ToolLog snap={snap} />}
    </div>
  );
}

function CustomerTextControls({ tool, placed }: { tool: Tool; placed: boolean }) {
  const [phrase, setPhrase] = useState('');
  const [who, setWho] = useState<{ name: string; credit: number | null } | null>(null);
  const [useCredit, setUseCredit] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Match[]>([]);
  const [noInventory, setNoInventory] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [name, setName] = useState('');

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const r = await tool('search_products', { query });
    setMatches((r?.matches as Match[]) ?? []);
    setNoInventory(Boolean(r?.shop_has_no_inventory));
    setMessage((r?.instruction as string) ?? null);
  }

  async function add(args: Record<string, unknown>) {
    const r = await tool('add_to_order', { ...args, quantity: qty });
    setMessage(r?.added ? `Added ${qty} × ${r.item ?? args.item_name}` : String(r?.reason ?? 'Not added'));
    if (r?.added) setMatches([]);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const r = await tool('verify_customer', { phrase });
    if (r?.verified) {
      setWho({ name: String(r.name), credit: (r.credit_available_rupees as number | null) ?? null });
      const usual = (r.usual_items as Match[] | undefined) ?? [];
      setMatches(usual);
      setMessage(usual.length ? `Welcome back, ${r.name}. Your usual:` : `Welcome back, ${r.name}.`);
    } else {
      setMessage(String(r?.instruction ?? r?.reason ?? 'Not verified'));
    }
  }

  if (placed) return null;
  return (
    <div className="space-y-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
      {who ? (
        <p className="text-sm">
          <Badge tone="green">verified</Badge> {who.name}
          {who.credit !== null && <span className="text-stone-500"> · credit left {rupees(who.credit)}</span>}
        </p>
      ) : (
        <form onSubmit={verify} className="flex gap-2">
          <input value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="Secret phrase (optional), e.g. blue mango" className={`${input} flex-1`} />
          <button className={btnGhost} disabled={!phrase.trim()}>
            Verify
          </button>
        </form>
      )}
      <form onSubmit={search} className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ask for an item, e.g. haalu, atta 5 kg" className={`${input} flex-1`} />
        <input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value)))} className={`${input} w-16`} title="Quantity" />
        <button className={btnGhost} disabled={!query.trim()}>
          Search
        </button>
      </form>
      {message && <p className="text-sm text-stone-700">{message}</p>}
      {noInventory && query && (
        <button className={btn} onClick={() => add({ item_name: query })}>
          Add “{query}” anyway (availability not checked)
        </button>
      )}
      <ul className="space-y-1">
        {matches.map((m) => (
          <li key={m.item_id} className="flex items-center justify-between gap-2 text-sm">
            <span>
              {m.name} <span className="text-stone-500">{rupees(m.price_rupees)}</span>{' '}
              <Badge tone={m.can_order ? (m.stock.startsWith('in stock') ? 'green' : 'blue') : 'red'}>{m.stock}</Badge>
            </span>
            <button className={btnGhost} onClick={() => add({ item_id: m.item_id })}>
              Add {qty}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 pt-3">
        {!who && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer name" className={`${input} flex-1`} />}
        {who && who.credit !== null && (
          <label className="flex flex-1 items-center gap-2 text-sm">
            <input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} /> Put on my account (credit)
          </label>
        )}
        <button
          className={btn}
          onClick={async () => {
            const r = await tool('place_order', { customer_name: name, use_credit: useCredit });
            setMessage(r?.placed ? null : String(r?.reason ?? 'Not placed'));
          }}
        >
          Place order
        </button>
      </div>
    </div>
  );
}

type StockMatch = { item_id?: string; catalog_id?: string; name: string; stock?: number | string; price_rupees?: number | null; mrp_rupees?: number | null };

type OrderRow = { order_number: number; customer: string; items: string[]; total: string; status: string; needs_confirmation: boolean; payment: string; verified: boolean };

function ShopkeeperTextControls({ tool }: { tool: Tool }) {
  const [result, setResult] = useState<{ status: string; count: number; orders: OrderRow[] } | null>(null);
  const [report, setReport] = useState<{ title: string; data: Record<string, unknown> } | null>(null);
  const [query, setQuery] = useState('');
  const [qty, setQty] = useState(10);
  const [matches, setMatches] = useState<StockMatch[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    const r = await tool('find_product', { query });
    setMatches([...((r?.in_your_shop as StockMatch[]) ?? []), ...((r?.in_catalog_not_yet_stocked as StockMatch[]) ?? [])]);
    setMessage(null);
  }

  async function update(m: StockMatch, mode: 'add' | 'set') {
    const r = await tool('update_stock', { item_id: m.item_id, catalog_id: m.catalog_id, quantity: qty, mode });
    setMessage(r?.updated ? `${r.item}: now ${r.stock_now} in stock` : String(r?.reason ?? 'Not updated'));
    if (r?.updated) setMatches(null);
  }

  async function addNew() {
    const r = await tool('add_new_product', { name: query, quantity: qty, confirm_new: true });
    setMessage(r?.created ? `Added ${r.item} (shop only), ${r.stock_now} in stock` : String(r?.reason ?? 'Not added'));
    if (r?.created) setMatches(null);
  }

  return (
    <div className="space-y-4 rounded-lg border border-stone-200 bg-stone-50 p-3">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase text-stone-500">Stock</p>
        <form onSubmit={find} className="flex gap-2">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Product, e.g. milk biscuits" className={`${input} flex-1`} />
          <input type="number" min={0} value={qty} onChange={(e) => setQty(Math.max(0, Number(e.target.value)))} className={`${input} w-20`} title="Quantity" />
          <button className={btnGhost} disabled={!query.trim()}>
            Find
          </button>
        </form>
        {message && <p className="text-sm text-stone-700">{message}</p>}
        {matches && (
          <ul className="space-y-1 text-sm">
            {matches.map((m) => (
              <li key={m.item_id ?? m.catalog_id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {m.name}{' '}
                  {m.item_id ? <Badge tone="green">in shop: {String(m.stock)}</Badge> : <Badge>catalog</Badge>}
                </span>
                <span className="flex gap-1">
                  <button className={btnGhost} onClick={() => update(m, 'add')}>
                    +{qty}
                  </button>
                  <button className={btnGhost} onClick={() => update(m, 'set')}>
                    Set {qty}
                  </button>
                </span>
              </li>
            ))}
            {query.trim() && (
              <li>
                <button className={btnGhost} onClick={addNew}>
                  Add “{query.trim()}” as a new shop product ({qty})
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      <div className="space-y-2 border-t border-stone-200 pt-3">
        <p className="text-xs font-semibold uppercase text-stone-500">Orders</p>
        <div className="flex gap-2">
          <button className={btn} onClick={async () => setResult((await tool('list_orders', { status: 'open' })) as never)}>
            “List my orders”
          </button>
          <button className={btnGhost} onClick={async () => setResult((await tool('list_orders', { status: 'all' })) as never)}>
            “List all orders”
          </button>
        </div>
        {result && (
          <div className="text-sm">
            <p className="mb-1 font-medium">{result.count} orders</p>
            <ol className="space-y-2">
              {result.orders.map((o) => (
                <li key={o.order_number} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    #{o.order_number} {o.customer}: {o.items.join(', ')} · {o.total} <Badge>{o.status}</Badge>
                    {o.payment === 'credit' && <Badge tone="blue">credit</Badge>}
                    {!o.verified && <Badge tone="red">unverified</Badge>}
                  </span>
                  {(o.status === 'placed' || o.status === 'confirmed') && (
                    <span className="flex gap-1">
                      {o.needs_confirmation ? (
                        <button className={btnGhost} onClick={async () => { await tool('confirm_order', { order_number: o.order_number }); setResult((await tool('list_orders', { status: result.status })) as never); }}>
                          “Confirm”
                        </button>
                      ) : (
                        <button className={btnGhost} onClick={async () => { await tool('mark_fulfilled', { order_number: o.order_number }); setResult((await tool('list_orders', { status: result.status })) as never); }}>
                          “Packed”
                        </button>
                      )}
                      <button className={btnGhost} onClick={async () => { await tool('cancel_order', { order_number: o.order_number }); setResult((await tool('list_orders', { status: result.status })) as never); }}>
                        “Cancel”
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      <div className="space-y-2 border-t border-stone-200 pt-3">
        <p className="text-xs font-semibold uppercase text-stone-500">End of day</p>
        <div className="flex flex-wrap gap-2">
          {([
            ['“How did we do today?”', 'daily_summary', {}],
            ['“What did people ask for?”', 'top_missed_items', {}],
            ['“Top customers?”', 'top_customers', {}],
          ] as const).map(([label, name, args]) => (
            <button key={name} className={btnGhost} onClick={async () => setReport({ title: label, data: (await tool(name, args)) ?? {} })}>
              {label}
            </button>
          ))}
        </div>
        {report && (
          <pre className="max-h-48 overflow-auto rounded bg-white p-2 text-xs text-stone-700">{JSON.stringify(report.data, null, 2)}</pre>
        )}
      </div>
    </div>
  );
}

function Transcript({ lines }: { lines: Snapshot['transcript'] }) {
  if (lines.length === 0) return <p className="text-xs text-stone-400">Transcript appears here as you talk.</p>;
  return (
    <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-stone-200 p-3 text-sm">
      {lines.map((l, i) => (
        <p key={i} className={l.role === 'assistant' ? 'text-emerald-900' : 'text-stone-700'}>
          <span className="mr-1 text-xs font-semibold uppercase text-stone-400">{l.role === 'assistant' ? 'Agent' : 'You'}</span>
          {l.text}
        </p>
      ))}
    </div>
  );
}

function CartView({ snap }: { snap: Snapshot }) {
  const { call, order } = snap;
  const lines = order?.lines ?? call.cart;
  return (
    <div className="rounded-lg border border-stone-200 p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{order ? `Order #${order.number} placed for ${order.customerName}` : 'Order so far'}</h3>
        {order && <Badge tone="green">placed</Badge>}
      </div>
      {lines.length === 0 ? (
        <p className="text-sm text-stone-500">Empty</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>
                {l.qty} × {l.name}{' '}
                {l.stock === 'not_checked' && <Badge tone="red">not checked</Badge>}
                {l.stock === 'not_tracked' && <Badge tone="blue">stock not tracked</Badge>}
              </span>
              <span className="text-stone-500">{l.price === null ? '—' : rupees(l.price * l.qty)}</span>
            </li>
          ))}
        </ul>
      )}
      {order && <p className="mt-2 text-right text-sm font-medium">Total {rupees(order.total)}</p>}
    </div>
  );
}

function ToolLog({ snap }: { snap: Snapshot }) {
  const events = snap.call.events;
  if (events.length === 0) return null;
  return (
    <details className="rounded-lg border border-stone-200 p-3 text-xs" open>
      <summary className="cursor-pointer text-sm font-semibold">Tool calls ({events.length})</summary>
      <ol className="mt-2 max-h-72 space-y-2 overflow-y-auto">
        {[...events].reverse().map((e, i) => (
          <li key={i} className="rounded bg-stone-50 p-2 font-mono">
            <div className="text-emerald-800">
              {e.tool}({JSON.stringify(e.args)})
            </div>
            <div className="mt-1 whitespace-pre-wrap break-words text-stone-600">{JSON.stringify(e.result)}</div>
          </li>
        ))}
      </ol>
    </details>
  );
}

