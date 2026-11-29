import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istDay, summarize, topCustomers, topMissed } from './analytics.ts';
import type { DemandMiss, Order } from './types.ts';

const order = (o: Partial<Order>): Order => ({
  _id: Math.random().toString(16).slice(2),
  shopId: 's',
  number: 1,
  customerName: 'Priya',
  verified: true,
  payment: 'pay_on_delivery',
  needsConfirmation: false,
  lines: [{ name: 'Milk', qty: 2, price: 24, stock: 'in_stock' }],
  total: 48,
  status: 'placed',
  source: 'simulated_call',
  createdAt: '2026-11-29T05:00:00.000Z',
  ...o,
});

test('istDay uses the Indian calendar day', () => {
  // 20:00 UTC on the 28th is 01:30 on the 29th in India.
  const { start, end } = istDay(new Date('2026-11-28T20:00:00.000Z'));
  assert.equal(start, '2026-11-28T18:30:00.000Z');
  assert.equal(end, '2026-11-29T18:30:00.000Z');
  assert.equal(istDay(new Date('2026-11-28T20:00:00.000Z'), 1).start, '2026-11-27T18:30:00.000Z');
});

test('summary counts live orders and splits by status', () => {
  const s = summarize([
    order({ status: 'fulfilled' }),
    order({ status: 'placed', needsConfirmation: true, payment: 'credit' }),
    order({ status: 'confirmed', total: null }),
    order({ status: 'cancelled', total: 999 }),
  ]);
  assert.deepEqual(
    { orders: s.orders, value: s.value_rupees, fulfilled: s.fulfilled, pending: s.pending, waiting: s.awaiting_confirmation, cancelled: s.cancelled, credit: s.on_credit_rupees, unpriced: s.unpriced_orders, items: s.items },
    { orders: 3, value: 96, fulfilled: 1, pending: 2, waiting: 1, cancelled: 1, credit: 48, unpriced: 1, items: 6 },
  );
});

test('missed items group by wording', () => {
  const m = (query: string, at: string): DemandMiss => ({ _id: query + at, shopId: 's', query, at });
  const top = topMissed([m('Amul Cheese', '2026-11-20'), m('amul cheese!', '2026-11-22'), m('toothbrush', '2026-11-21')]);
  assert.equal(top[0].times, 2);
  assert.equal(top[1].item, 'toothbrush');
});

test('top customers and lapsed regulars', () => {
  const now = new Date('2026-11-29T06:00:00.000Z');
  const r = topCustomers(
    [
      order({ customerId: 'p', customerName: 'Priya', createdAt: '2026-11-28T03:00:00.000Z' }),
      order({ customerId: 'p', customerName: 'Priya', createdAt: '2026-11-20T03:00:00.000Z' }),
      order({ customerId: 'l', customerName: 'Lakshmamma', createdAt: '2026-11-03T03:00:00.000Z', total: 500 }),
      order({ customerId: 'l', customerName: 'Lakshmamma', createdAt: '2026-11-12T03:00:00.000Z', total: 300 }),
      order({ customerName: 'walk-in', createdAt: '2026-11-28T03:00:00.000Z', status: 'cancelled' }),
    ],
    now,
  );
  assert.deepEqual(r.top.map((c) => c.name), ['Lakshmamma', 'Priya']);
  assert.deepEqual(r.lapsed_regulars.map((c) => c.name), ['Lakshmamma']);
});
