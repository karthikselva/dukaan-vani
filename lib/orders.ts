import 'server-only';
import { cols, now } from './db';
import type { Order } from './types';

/**
 * Order state changes, shared by the shopkeeper's voice tools and the shop
 * page buttons so both follow the same rules:
 *   placed -> confirmed (needed when needsConfirmation) -> fulfilled
 *   placed | confirmed -> cancelled (tracked stock goes back on the shelf)
 * Fulfilling a credit order adds its total to the customer's balance.
 */

type Result = { ok: true; order: Order } | { ok: false; reason: string };

async function load(shopId: string, ref: { orderId?: string; number?: number }) {
  const { orders } = await cols();
  if (ref.orderId) return orders.findOne({ _id: ref.orderId, shopId });
  if (ref.number !== undefined) return orders.findOne({ shopId, number: ref.number });
  return null;
}

export async function confirmOrder(shopId: string, ref: { orderId?: string; number?: number }): Promise<Result> {
  const order = await load(shopId, ref);
  if (!order) return { ok: false, reason: 'No such order' };
  if (order.status !== 'placed') return { ok: false, reason: `Order #${order.number} is already ${order.status}` };
  const at = now();
  await (await cols()).orders.updateOne({ _id: order._id, status: 'placed' }, { $set: { status: 'confirmed', confirmedAt: at } });
  return { ok: true, order: { ...order, status: 'confirmed', confirmedAt: at } };
}

export async function fulfilOrder(shopId: string, ref: { orderId?: string; number?: number }): Promise<Result> {
  const order = await load(shopId, ref);
  if (!order) return { ok: false, reason: 'No such order' };
  if (order.status === 'fulfilled' || order.status === 'cancelled') return { ok: false, reason: `Order #${order.number} is already ${order.status}` };
  if (order.needsConfirmation && order.status !== 'confirmed') {
    return { ok: false, reason: `Order #${order.number} needs confirming first (${order.verified ? 'availability was not checked' : 'caller was not verified'})` };
  }
  const { orders, customers } = await cols();
  const at = now();
  // Conditional on the current status so a double tap can't fulfil (and charge) twice.
  const changed = await orders.updateOne({ _id: order._id, status: order.status }, { $set: { status: 'fulfilled', fulfilledAt: at } });
  if (!changed) return { ok: false, reason: 'Order changed meanwhile; try again' };
  if (order.payment === 'credit' && order.customerId && order.total) {
    await customers.updateOne({ _id: order.customerId, shopId }, { $inc: { balance: order.total } });
  }
  return { ok: true, order: { ...order, status: 'fulfilled', fulfilledAt: at } };
}

export async function cancelOrder(shopId: string, ref: { orderId?: string; number?: number }): Promise<Result> {
  const order = await load(shopId, ref);
  if (!order) return { ok: false, reason: 'No such order' };
  if (order.status === 'fulfilled' || order.status === 'cancelled') return { ok: false, reason: `Order #${order.number} is already ${order.status}` };
  const { orders, listings } = await cols();
  const at = now();
  const changed = await orders.updateOne({ _id: order._id, status: order.status }, { $set: { status: 'cancelled', cancelledAt: at } });
  if (!changed) return { ok: false, reason: 'Order changed meanwhile; try again' };
  // Stock was taken when the order was placed; put tracked lines back.
  for (const l of order.lines) {
    // qty $gte 0: skip listings the shopkeeper has since switched to "not tracked" (null).
    if (l.stock === 'in_stock' && l.listingId) await listings.updateOne({ _id: l.listingId, shopId, qty: { $gte: 0 } }, { $inc: { qty: l.qty } });
  }
  return { ok: true, order: { ...order, status: 'cancelled', cancelledAt: at } };
}
