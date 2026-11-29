'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { LanguageOption } from '@/lib/languages';
import { LanguageSelect, LiveDot, Notice, ToolLog, Transcript } from '../call/bits';
import { useCall, type Call, type ToolFn } from '../call/useCall';
import { Badge, btn, btnGhost, input, rupees } from '../ui';

const Ctx = createContext<{ open: () => void; live: boolean } | null>(null);

/**
 * The shop assistant as a right-side drawer, mounted once in the shop layout
 * so it survives tab changes. Closing the drawer keeps the call running.
 */
export function AssistantProvider({
  shopId,
  voiceConfigured,
  languages,
  children,
}: {
  shopId: string;
  voiceConfigured: boolean;
  languages: LanguageOption[];
  children: ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const call = useCall({ shopId, kind: 'shopkeeper', languages });
  const live = call.status === 'live' || call.status === 'starting';

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen]);

  return (
    <Ctx.Provider value={{ open: () => setOpen(true), live }}>
      {children}

      {/* Phone: round button bottom-right */}
      <button
        onClick={() => setOpen(true)}
        aria-label="Open shop assistant"
        className="fixed bottom-5 right-5 z-30 grid h-14 w-14 place-items-center rounded-full bg-emerald-700 text-2xl text-white shadow-lg sm:hidden"
      >
        🎙{live && <span className="absolute right-1 top-1 h-3 w-3 rounded-full border-2 border-white bg-red-500" />}
      </button>

      {isOpen && <div onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-black/20" aria-hidden />}
      <aside
        aria-label="Shop assistant"
        aria-hidden={!isOpen}
        inert={!isOpen}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-stone-200 bg-white shadow-xl transition-transform duration-200 ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <ShopAssistant call={call} voiceConfigured={voiceConfigured} languages={languages} onClose={() => setOpen(false)} />
      </aside>
    </Ctx.Provider>
  );
}

/** "🎙 Shop assistant" in the title row (desktop); shows when a call is running. */
export function OpenAssistantButton() {
  const ctx = useContext(Ctx);
  if (!ctx) return null;
  return (
    // Phone uses the round 🎙 button instead (wrapper: `btn` sets its own display).
    <span className="hidden sm:block">
      <button onClick={ctx.open} className={btn}>
        🎙 Shop assistant{ctx.live && <span className="ml-1 rounded-full bg-white/20 px-1.5 text-xs">● on call</span>}
      </button>
    </span>
  );
}

const EXAMPLES = ['“Received 150 Milk Bikis”', '“List my orders”', '“How did we do today?”'];

function ShopAssistant({ call, voiceConfigured, languages, onClose }: { call: Call; voiceConfigured: boolean; languages: LanguageOption[]; onClose: () => void }) {
  const { status, mode, snap, error, agentLevel, muted } = call;
  const live = status === 'live';
  const statusText =
    status === 'starting' ? 'Connecting…' : !live ? null : mode === 'text' ? 'text call' : agentLevel > 5 ? 'agent speaking' : 'on call, speak now';

  return (
    <>
      <div className="flex items-center gap-2 border-b border-stone-200 px-4 py-3">
        <h2 className="font-semibold">Shop assistant</h2>
        {statusText && (
          <span className="flex items-center gap-1.5 text-xs text-emerald-700">
            <LiveDot level={agentLevel} /> {statusText}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {live && mode === 'voice' && (
            <button className={`${btnGhost} py-1`} onClick={call.toggleMute}>
              {muted ? 'Unmute' : 'Mute'}
            </button>
          )}
          {(live || status === 'starting') && (
            <button className={`${btnGhost} py-1 text-red-700`} onClick={call.end} disabled={status === 'starting'}>
              End call
            </button>
          )}
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-md text-stone-500 hover:bg-stone-100" title={live ? 'Close (the call keeps running)' : 'Close'} aria-label="Close drawer">
            ✕
          </button>
        </span>
      </div>

      {error && (
        <div className="px-4 pt-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}

      {live && mode === 'text' ? (
        <TextCall tool={call.tool} />
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          {live || status === 'starting' ? (
            <>
              <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
                {EXAMPLES.map((e) => (
                  <span key={e} className="rounded-full bg-stone-100 px-2.5 py-1">
                    {e}
                  </span>
                ))}
              </div>
              <Transcript lines={snap?.transcript ?? []} empty="What you and the assistant say appears here." />
              <p className="mt-3 text-xs text-stone-400">The tabs behind this drawer update as the assistant changes stock or orders.</p>
            </>
          ) : (
            <>
              {status === 'ended' && <div className="mb-3"><Notice tone="stone">Call ended.</Notice></div>}
              <p className="mb-3 text-sm text-stone-600">Talk to the shop like you would to a helper: update stock, go through orders, or ask how the day went.</p>
              <div className="flex flex-wrap items-center gap-2">
                <LanguageSelect value={call.lang} onChange={call.setLang} languages={languages} disabled={!voiceConfigured} />
                <button className={btn} onClick={() => call.start('voice')} disabled={!voiceConfigured} title={voiceConfigured ? '' : 'Needs Agora keys in .env.local'}>
                  🎙 Talk
                </button>
                <button className={btnGhost} onClick={() => call.start('text')}>
                  ⌨ Type
                </button>
              </div>
              {!voiceConfigured && <p className="mt-2 text-xs text-stone-500">Voice needs Agora keys in .env.local. “Type” runs the same tools.</p>}
              {status === 'ended' && snap && snap.transcript.length > 0 && (
                <div className="mt-4">
                  <Transcript lines={snap.transcript} empty="" />
                </div>
              )}
              <h3 className="mb-2 mt-6 text-xs font-semibold uppercase text-stone-500">Things you can say</h3>
              <ul className="space-y-1.5 text-sm text-stone-700">
                <li>📦 “Received 150 packets of milk biscuits”</li>
                <li>📦 “Add homemade pickle 250 gram, 10 pieces”</li>
                <li>📋 “List my orders”, then “packed” after each</li>
                <li>📊 “How did we do today?” · “What did people ask for?” · “Top customers?”</li>
              </ul>
            </>
          )}
        </div>
      )}

      <ToolLog snap={snap} className="border-t border-stone-100 px-4 py-2" />
    </>
  );
}

type Pane = 'stock' | 'orders' | 'day';

/** Text call: Stock / Orders / Today as one segmented switch; each runs the voice tools. */
function TextCall({ tool }: { tool: ToolFn }) {
  const [pane, setPane] = useState<Pane>('stock');
  const [openCount, setOpenCount] = useState<number | null>(null);
  const segs: [Pane, string][] = [
    ['stock', '📦 Stock'],
    ['orders', '📋 Orders'],
    ['day', '📊 Today'],
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-4 pt-3">
        <div role="tablist" className="grid grid-cols-3 gap-1 rounded-lg bg-stone-100 p-1 text-sm font-medium text-stone-500">
          {segs.map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={pane === k}
              onClick={() => setPane(k)}
              className={`rounded-md py-1.5 ${pane === k ? 'bg-white text-stone-900 shadow-sm' : 'hover:text-stone-700'}`}
            >
              {label} {k === 'orders' && openCount !== null && openCount > 0 && <Badge tone="amber">{openCount}</Badge>}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {/* Panes stay mounted so their results survive switching. */}
        <div hidden={pane !== 'stock'}>
          <StockPane tool={tool} />
        </div>
        <div hidden={pane !== 'orders'}>
          <OrdersPane tool={tool} active={pane === 'orders'} onCount={setOpenCount} />
        </div>
        <div hidden={pane !== 'day'}>
          <DayPane tool={tool} />
        </div>
      </div>
    </div>
  );
}

type StockMatch = { item_id?: string; catalog_id?: string; name: string; stock?: number | string; price_rupees?: number | null; mrp_rupees?: number | null };

function StockPane({ tool }: { tool: ToolFn }) {
  const [query, setQuery] = useState('');
  const [qty, setQty] = useState(10);
  const [matches, setMatches] = useState<StockMatch[] | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    const r = await tool('find_product', { query });
    setMatches([...((r?.in_your_shop as StockMatch[]) ?? []), ...((r?.in_catalog_not_yet_stocked as StockMatch[]) ?? [])]);
    setMessage(null);
  }

  async function update(m: StockMatch, mode: 'add' | 'set') {
    const r = await tool('update_stock', { item_id: m.item_id, catalog_id: m.catalog_id, quantity: qty, mode });
    setMessage(r?.updated ? { ok: true, text: `✓ ${r.item}: now ${r.stock_now} in stock` } : { ok: false, text: String(r?.reason ?? 'Not updated') });
    if (r?.updated) setMatches(null);
  }

  async function addNew() {
    const r = await tool('add_new_product', { name: query, quantity: qty, confirm_new: true });
    setMessage(r?.created ? { ok: true, text: `✓ Added ${r.item} (shop only), ${r.stock_now} in stock` } : { ok: false, text: String(r?.reason ?? 'Not added') });
    if (r?.created) setMatches(null);
  }

  return (
    <div className="space-y-3">
      <form onSubmit={find} className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Product, e.g. milk biscuits" className={`${input} min-w-0 flex-1`} />
        <input type="number" min={0} value={qty} onChange={(e) => setQty(Math.max(0, Number(e.target.value)))} className={`${input} w-20`} title="Quantity" aria-label="Quantity" />
        <button className={btnGhost} disabled={!query.trim()}>
          Find
        </button>
      </form>
      {matches && (
        <>
          {matches.length > 0 ? (
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 text-sm">
              {matches.map((m) => (
                <li key={m.item_id ?? m.catalog_id} className="flex flex-wrap items-center gap-2 p-2.5">
                  <span className="min-w-0 flex-1">
                    {m.name} {m.item_id ? <Badge tone="green">in shop: {String(m.stock)}</Badge> : <Badge>catalog</Badge>}
                  </span>
                  <button className={`${btn} py-1`} onClick={() => update(m, 'add')}>
                    +{qty}
                  </button>
                  <button className={`${btnGhost} py-1`} onClick={() => update(m, 'set')}>
                    Set {qty}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-500">Nothing matches in your shop or the catalog.</p>
          )}
          {query.trim() && (
            <button className="text-sm text-emerald-700 hover:text-emerald-900" onClick={addNew}>
              + Add “{query.trim()}” as a new shop product ({qty})
            </button>
          )}
        </>
      )}
      {message && <Notice tone={message.ok ? 'green' : 'red'}>{message.text}</Notice>}
    </div>
  );
}

type OrderRow = { order_number: number; customer: string; items: string[]; total: string; status: string; needs_confirmation: boolean; payment: string; verified: boolean };
type OrderList = { status: string; count: number; orders: OrderRow[] };

function OrdersPane({ tool, active, onCount }: { tool: ToolFn; active: boolean; onCount: (n: number) => void }) {
  const [result, setResult] = useState<OrderList | null>(null);
  const [which, setWhich] = useState<'open' | 'all'>('open');

  async function load(status: 'open' | 'all') {
    setWhich(status);
    const r = (await tool('list_orders', { status })) as OrderList | null;
    setResult(r);
    if (r && status === 'open') onCount(r.count);
  }

  // First time the pane opens: "List my orders".
  useEffect(() => {
    if (active && !result) void load('open');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  async function act(name: 'confirm_order' | 'mark_fulfilled' | 'cancel_order', n: number) {
    await tool(name, { order_number: n });
    await load(which);
  }

  const pill = (on: boolean) => `rounded-full px-3 py-1 ${on ? 'bg-stone-900 text-white' : 'border border-stone-300 hover:bg-stone-100'}`;
  return (
    <div className="space-y-3">
      <div className="flex gap-1 text-sm">
        <button className={pill(which === 'open')} onClick={() => load('open')}>
          “List my orders”
        </button>
        <button className={pill(which === 'all')} onClick={() => load('all')}>
          “List all orders”
        </button>
      </div>
      {result &&
        (result.orders.length === 0 ? (
          <p className="text-sm text-stone-500">{which === 'open' ? 'No open orders.' : 'No orders yet.'}</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {result.orders.map((o) => {
              const open = o.status === 'placed' || o.status === 'confirmed';
              return (
                <li key={o.order_number} className={`rounded-lg border p-2.5 ${open && o.needs_confirmation ? 'border-red-200' : 'border-stone-200'}`}>
                  <div className="flex flex-wrap items-center gap-1">
                    <b>
                      #{o.order_number} {o.customer}
                    </b>{' '}
                    · {o.total} {!open && <Badge>{o.status}</Badge>}
                    {o.status === 'confirmed' && <Badge tone="blue">confirmed</Badge>}
                    {o.payment === 'credit' && <Badge tone="blue">credit</Badge>}
                    {!o.verified && <Badge tone="red">unverified</Badge>}
                  </div>
                  <div className="text-stone-600">{o.items.join(', ')}</div>
                  {open && (
                    <div className="mt-2 flex gap-1">
                      {o.needs_confirmation ? (
                        <button className={`${btn} py-1`} onClick={() => act('confirm_order', o.order_number)}>
                          “Confirm”
                        </button>
                      ) : (
                        <button className={`${btn} py-1`} onClick={() => act('mark_fulfilled', o.order_number)}>
                          “Packed”
                        </button>
                      )}
                      <button className={`${btnGhost} py-1 text-red-700`} onClick={() => act('cancel_order', o.order_number)}>
                        “Cancel”
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        ))}
    </div>
  );
}

type Report = { kind: 'daily_summary' | 'top_missed_items' | 'top_customers'; data: Record<string, unknown> };

function DayPane({ tool }: { tool: ToolFn }) {
  const [report, setReport] = useState<Report | null>(null);
  const asks: [Report['kind'], string][] = [
    ['daily_summary', '“How did we do today?”'],
    ['top_missed_items', '“What did people ask for?”'],
    ['top_customers', '“Top customers?”'],
  ];
  const pill = (on: boolean) => `rounded-full px-3 py-1 ${on ? 'bg-stone-900 text-white' : 'border border-stone-300 hover:bg-stone-100'}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1 text-sm">
        {asks.map(([kind, label]) => (
          <button key={kind} className={pill(report?.kind === kind)} onClick={async () => setReport({ kind, data: (await tool(kind, {})) ?? {} })}>
            {label}
          </button>
        ))}
      </div>
      {report && (
        <div className="rounded-lg border border-stone-200 p-3 text-sm">
          <ReportView report={report} />
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-stone-400">Raw answer</summary>
            <pre className="mt-1 max-h-48 overflow-auto rounded bg-stone-50 p-2">{JSON.stringify(report.data, null, 2)}</pre>
          </details>
        </div>
      )}
    </div>
  );
}

function ReportView({ report: { kind, data } }: { report: Report }) {
  const num = (k: string) => Number(data[k] ?? 0);
  if (kind === 'daily_summary') {
    const cells: [string, string][] = [
      ['Orders', String(num('orders'))],
      ['Value', rupees(num('value_rupees'))],
      ['Packed', String(num('fulfilled'))],
      ['Pending', String(num('pending'))],
    ];
    return (
      <>
        <p className="font-medium">{data.day === 'yesterday' ? 'Yesterday' : 'Today so far'}</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {cells.map(([l, v]) => (
            <div key={l}>
              <span className="text-stone-500">{l}</span> <b className="tabular-nums">{v}</b>
            </div>
          ))}
        </div>
        {(num('awaiting_confirmation') > 0 || num('on_credit_rupees') > 0 || num('cancelled') > 0) && (
          <p className="mt-2 text-xs text-stone-500">
            {[
              num('awaiting_confirmation') > 0 && `${num('awaiting_confirmation')} awaiting confirmation`,
              num('on_credit_rupees') > 0 && `${rupees(num('on_credit_rupees'))} on credit`,
              num('cancelled') > 0 && `${num('cancelled')} cancelled`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </>
    );
  }
  if (kind === 'top_missed_items') {
    const items = (data.items as { item: string; times: number }[] | undefined) ?? [];
    return (
      <>
        <p className="font-medium">Asked for, not stocked · {String(data.days ?? 7)} days</p>
        {items.length === 0 ? (
          <p className="mt-1 text-stone-500">Nothing missed.</p>
        ) : (
          <ul className="mt-1 space-y-0.5">
            {items.map((m) => (
              <li key={m.item} className="flex justify-between">
                <span>{m.item}</span>
                <span className="tabular-nums text-stone-500">×{m.times}</span>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  const top = (data.top as { name: string; orders: number; value_rupees: number }[] | undefined) ?? [];
  const lapsed = (data.lapsed_regulars as { name: string; orders: number }[] | undefined) ?? [];
  return (
    <>
      <p className="font-medium">Top customers · {String(data.days ?? 30)} days</p>
      {top.length === 0 ? (
        <p className="mt-1 text-stone-500">No orders yet.</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {top.map((c, i) => (
            <li key={i} className="flex justify-between">
              <span>{c.name}</span>
              <span className="tabular-nums text-stone-500">
                {c.orders} · {rupees(c.value_rupees)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {lapsed.length > 0 && <p className="mt-2 text-xs text-stone-500">Gone quiet: {lapsed.map((c) => c.name).join(', ')}</p>}
    </>
  );
}

