import 'server-only';
import { cols, newId, nextOrderNumber, now } from './db';
import { displayName, rank } from './match';
import type { CallSession, Listing, Order, OrderLine, Product } from './types';

/**
 * The tools behind every call. The Agora voice agent reaches them through
 * POST /api/tools/[tool]; the text simulation through POST /api/call/[id]/tool.
 * Both run the same functions, so a text run shows exactly what voice would do.
 */

export const CUSTOMER_TOOLS = ['search_products', 'add_to_order', 'remove_from_order', 'view_order', 'place_order'] as const;
export const SHOPKEEPER_TOOLS = ['list_orders'] as const;
export type ToolName = (typeof CUSTOMER_TOOLS)[number] | (typeof SHOPKEEPER_TOOLS)[number];
type Args = Record<string, unknown>;

interface OfferItem {
  listing: Listing;
  product: Product;
  name: string;
  brand?: string;
  variant?: string;
  category: string;
  aliases: string[];
}

async function shopOffer(shopId: string): Promise<OfferItem[]> {
  const { listings, products } = await cols();
  const ls = await listings.find({ shopId });
  if (ls.length === 0) return [];
  const ps = await products.find({ _id: { $in: ls.map((l) => l.productId) } });
  const byId = new Map(ps.map((p) => [p._id, p]));
  return ls.flatMap((listing) => {
    const product = byId.get(listing.productId);
    // A shop may only list global products or its own.
    if (!product || (product.shopId !== null && product.shopId !== shopId)) return [];
    return [{ listing, product, name: product.name, brand: product.brand, variant: product.variant, category: product.category, aliases: product.aliases }];
  });
}

function stockText(l: Listing, inCart = 0) {
  if (l.qty === null) return 'stock not tracked, can be ordered';
  const left = l.qty - inCart;
  return left > 0 ? `in stock, ${left} available` : 'out of stock';
}

function describe(o: OfferItem, cart: OrderLine[]) {
  const inCart = cart.find((c) => c.listingId === o.listing._id)?.qty ?? 0;
  return {
    item_id: o.listing._id,
    name: displayName(o.product),
    price_rupees: o.listing.price,
    stock: stockText(o.listing, inCart),
    can_order: o.listing.qty === null || o.listing.qty - inCart > 0,
  };
}

const rupees = (n: number | null) => (n === null ? 'price not set' : `₹${n}`);

function cartSummary(cart: OrderLine[]) {
  const priced = cart.every((l) => l.price !== null);
  const total = priced ? cart.reduce((s, l) => s + (l.price ?? 0) * l.qty, 0) : null;
  return {
    items: cart.map((l) => ({ item_id: l.listingId ?? null, name: l.name, quantity: l.qty, price_rupees: l.price, stock: l.stock })),
    total_rupees: total,
    spoken: cart.length ? cart.map((l) => `${l.qty} × ${l.name}`).join(', ') + (total !== null ? `. Total ₹${total}.` : '.') : 'The order is empty.',
  };
}

async function recordMiss(call: CallSession, query: string) {
  await (await cols()).misses.insertOne({ _id: newId(), shopId: call.shopId, query, callId: call._id, at: now() });
}

async function saveCart(call: CallSession, cart: OrderLine[]) {
  call.cart = cart;
  await (await cols()).calls.updateOne({ _id: call._id }, { $set: { cart } });
}

// ---- customer tools ----

async function searchProducts(call: CallSession, args: Args) {
  const query = String(args.query ?? '').trim();
  if (!query) return { error: 'query is required' };
  const offer = await shopOffer(call.shopId);
  if (offer.length === 0) {
    return {
      matches: [],
      shop_has_no_inventory: true,
      instruction: 'This shop has not loaded its inventory. Take the item anyway with add_to_order using item_name and quantity, and tell the customer the shopkeeper will confirm availability.',
    };
  }
  const hits = rank(query, offer, 0.5, 5);
  if (hits.length === 0) {
    await recordMiss(call, query);
    return { matches: [], instruction: `"${query}" is not sold at this shop. Tell the customer briefly and ask if they need anything else.` };
  }
  return {
    matches: hits.map((h) => describe(h.item, call.cart)),
    instruction: hits.length > 1 ? 'If more than one size or brand fits, ask the customer which one.' : undefined,
  };
}

async function addToOrder(call: CallSession, args: Args) {
  if (call.orderId) return { added: false, reason: 'This call already placed its order.' };
  const quantity = Math.floor(Number(args.quantity ?? 1));
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 1000) return { added: false, reason: 'quantity must be a whole number from 1 to 1000' };
  const offer = await shopOffer(call.shopId);
  const itemId = typeof args.item_id === 'string' && args.item_id.trim() ? args.item_id.trim() : null;
  const itemName = String(args.item_name ?? '').trim();

  let item: OfferItem | undefined;
  if (itemId) {
    item = offer.find((o) => o.listing._id === itemId);
    if (!item) return { added: false, reason: 'Unknown item_id. Call search_products first.' };
  } else {
    if (!itemName) return { added: false, reason: 'Give item_id (from search_products) or item_name.' };
    if (offer.length === 0) {
      // No inventory loaded: take the order as is, shopkeeper confirms later.
      const cart = [...call.cart];
      const same = cart.find((l) => !l.listingId && l.name.toLowerCase() === itemName.toLowerCase());
      if (same) same.qty += quantity;
      else cart.push({ name: itemName, qty: quantity, price: null, stock: 'not_checked' });
      await saveCart(call, cart);
      return { added: true, availability: 'not checked, shopkeeper will confirm', order: cartSummary(cart) };
    }
    const hits = rank(itemName, offer, 0.5, 5);
    if (hits.length === 0) {
      await recordMiss(call, itemName);
      return { added: false, reason: `"${itemName}" is not sold at this shop.` };
    }
    const top = hits.filter((h) => h.score === hits[0].score);
    if (top.length > 1) return { added: false, reason: 'More than one item matches. Ask the customer which one.', options: top.map((h) => describe(h.item, call.cart)) };
    item = hits[0].item;
  }

  const cart = [...call.cart.map((l) => ({ ...l }))];
  const line = cart.find((l) => l.listingId === item.listing._id);
  const already = line?.qty ?? 0;
  const { qty } = item.listing;
  if (qty !== null && already + quantity > qty) {
    const left = Math.max(0, qty - already);
    const alternatives = offer
      .filter((o) => o.listing._id !== item.listing._id && o.product.name === item.product.name && (o.listing.qty === null || o.listing.qty > 0))
      .map((o) => describe(o, call.cart));
    return {
      added: false,
      reason: left === 0 ? `${displayName(item.product)} is out of stock.` : `Only ${left} of ${displayName(item.product)} available.`,
      available: left,
      alternatives,
    };
  }
  if (line) line.qty += quantity;
  else cart.push({ listingId: item.listing._id, productId: item.product._id, name: displayName(item.product), qty: quantity, price: item.listing.price, stock: qty === null ? 'not_tracked' : 'in_stock' });
  await saveCart(call, cart);
  return { added: true, item: displayName(item.product), quantity, order: cartSummary(cart) };
}

async function removeFromOrder(call: CallSession, args: Args) {
  if (call.orderId) return { removed: false, reason: 'This call already placed its order.' };
  const key = String(args.item_id ?? args.item_name ?? '').trim().toLowerCase();
  const cart = call.cart.filter((l) => l.listingId !== key && l.name.toLowerCase() !== key);
  if (cart.length === call.cart.length) return { removed: false, reason: 'That item is not in the order.', order: cartSummary(call.cart) };
  await saveCart(call, cart);
  return { removed: true, order: cartSummary(cart) };
}

async function viewOrder(call: CallSession) {
  return cartSummary(call.cart);
}

async function placeOrder(call: CallSession, args: Args) {
  const { listings, orders, calls } = await cols();
  if (call.orderId) {
    const existing = await orders.findOne({ _id: call.orderId });
    return { placed: true, order_number: existing?.number, note: 'Already placed on this call.' };
  }
  if (call.cart.length === 0) return { placed: false, reason: 'The order is empty.' };
  const customerName = String(args.customer_name ?? '').trim() || 'Walk-in caller';

  // Take tracked stock now; undo if any line no longer has enough.
  const taken: OrderLine[] = [];
  for (const line of call.cart) {
    if (line.stock !== 'in_stock' || !line.listingId) continue;
    const ok = await listings.updateOne({ _id: line.listingId, qty: { $gte: line.qty } }, { $inc: { qty: -line.qty }, $set: { updatedAt: now() } });
    if (!ok) {
      for (const t of taken) await listings.updateOne({ _id: t.listingId! }, { $inc: { qty: t.qty } });
      return { placed: false, reason: `${line.name} no longer has ${line.qty} in stock. Check with search_products and adjust the order.` };
    }
    taken.push(line);
  }

  const priced = call.cart.every((l) => l.price !== null);
  const order: Order = {
    _id: newId(),
    shopId: call.shopId,
    number: await nextOrderNumber(call.shopId),
    customerName,
    note: String(args.note ?? '').trim() || undefined,
    lines: call.cart,
    total: priced ? call.cart.reduce((s, l) => s + (l.price ?? 0) * l.qty, 0) : null,
    status: 'placed',
    source: 'simulated_call',
    callId: call._id,
    createdAt: now(),
  };
  await orders.insertOne(order);
  call.orderId = order._id;
  await calls.updateOne({ _id: call._id }, { $set: { orderId: order._id } });
  return {
    placed: true,
    order_number: order.number,
    total_rupees: order.total,
    needs_shopkeeper_confirmation: order.lines.some((l) => l.stock === 'not_checked'),
  };
}

// ---- shopkeeper tools ----

async function listOrders(call: CallSession, args: Args) {
  const status = args.status === 'all' ? 'all' : 'open';
  const { orders } = await cols();
  const rows = await orders.find(status === 'all' ? { shopId: call.shopId } : { shopId: call.shopId, status: 'placed' }, { sort: { createdAt: -1 }, limit: 20 });
  return {
    status,
    count: rows.length,
    orders: rows.map((o) => ({
      order_number: o.number,
      customer: o.customerName,
      status: o.status,
      placed_at: o.createdAt,
      items: o.lines.map((l) => `${l.qty} × ${l.name}${l.stock === 'not_checked' ? ' (availability not checked)' : ''}`),
      total: rupees(o.total),
      note: o.note,
    })),
  };
}

const IMPL: Record<ToolName, (call: CallSession, args: Args) => Promise<unknown>> = {
  search_products: searchProducts,
  add_to_order: addToOrder,
  remove_from_order: removeFromOrder,
  view_order: viewOrder,
  place_order: placeOrder,
  list_orders: listOrders,
};

/** Runs a tool for a call, enforcing which tools that kind of call may use, and logs it on the call. */
export async function runTool(call: CallSession, tool: string, args: Args) {
  const allowed: readonly string[] = call.kind === 'customer' ? CUSTOMER_TOOLS : SHOPKEEPER_TOOLS;
  let result: unknown;
  if (!allowed.includes(tool)) result = { error: `Tool ${tool} is not available on this call.` };
  else {
    try {
      result = await IMPL[tool as ToolName](call, args);
    } catch (e) {
      console.error(`[tool ${tool}]`, e);
      result = { error: 'Something went wrong. Apologise and try again.' };
    }
  }
  await (await cols()).calls.updateOne({ _id: call._id }, { $push: { events: { at: now(), tool, args, result } } });
  return result;
}
