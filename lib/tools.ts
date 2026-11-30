import 'server-only';
import { istDay, summarize, topCustomers as rankCustomers, topMissed } from './analytics';
import { CATEGORIES } from './categories';
import { cols, newId, nextOrderNumber, now } from './db';
import { cancelOrder, confirmOrder, fulfilOrder } from './orders';
import { phraseMatches } from './phrase';
import { language } from './languages';
import { displayName, hasNonLatin, rank, type Matchable } from './match';
import { englishCandidates } from './translate';
import type { CallSession, Customer, Listing, Order, OrderLine, Product } from './types';

/**
 * The tools behind every call. The Agora voice agent reaches them through
 * POST /api/tools/[tool]; the text simulation through POST /api/call/[id]/tool.
 * Both run the same functions, so a text run shows exactly what voice would do.
 */

export const CUSTOMER_TOOLS = ['verify_customer', 'search_products', 'list_products', 'add_to_order', 'remove_from_order', 'view_order', 'place_order'] as const;
export const SHOPKEEPER_TOOLS = [
  'list_orders', 'get_order', 'confirm_order', 'mark_fulfilled', 'cancel_order',
  'find_product', 'update_stock', 'add_new_product',
  'daily_summary', 'top_missed_items', 'top_customers',
] as const;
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

/**
 * rank() for any call language. The caller's own words are tried first; if
 * they are in another script (Tamil, Hindi, ...) or match nothing, the English
 * translation and transliteration from Sarvam are tried too, keeping each
 * item's best score. `english` is what was searched besides the original.
 */
async function rankAny<T extends Matchable>(call: CallSession, query: string, items: T[], min: number, limit: number) {
  const direct = rank(query, items, min, limit);
  if (direct.length > 0 && !hasNonLatin(query)) return { hits: direct, english: [] as string[] };
  const english = await englishCandidates(query, language(call.language).sarvam);
  const best = new Map<T, number>(direct.map((h) => [h.item, h.score]));
  for (const alt of english) {
    for (const h of rank(alt, items, min, limit)) best.set(h.item, Math.max(best.get(h.item) ?? 0, h.score));
  }
  const hits = [...best.entries()]
    .map(([item, score]) => ({ item, score }))
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, limit);
  return { hits, english };
}

/** What a miss is stored as: the caller's words plus the English, so the shopkeeper can read it. */
const missText = (query: string, english: string[]) => (english.length ? `${query} (${english[0]})` : query);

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

/** How often each listing was ordered at this shop, overall and by one customer ("your usual"). */
async function orderCounts(shopId: string, customerId?: string) {
  const { orders } = await cols();
  const past = await orders.find({ shopId, status: { $ne: 'cancelled' } }, { sort: { createdAt: -1 }, limit: 500 });
  const shop = new Map<string, number>();
  const mine = new Map<string, { times: number; qty: number }>();
  for (const o of past) {
    for (const l of o.lines) {
      if (!l.listingId) continue;
      shop.set(l.listingId, (shop.get(l.listingId) ?? 0) + 1);
      if (customerId && o.customerId === customerId) {
        const m = mine.get(l.listingId) ?? { times: 0, qty: 0 };
        m.times++;
        m.qty = Math.max(m.qty, l.qty);
        mine.set(l.listingId, m);
      }
    }
  }
  return { shop, mine };
}

async function verifiedCustomer(call: CallSession): Promise<Customer | null> {
  if (!call.customerId) return null;
  return (await cols()).customers.findOne({ _id: call.customerId, shopId: call.shopId });
}

/** Credit the customer can still use: limit minus balance owed minus open credit orders. null = no credit. */
async function creditAvailable(customer: Customer) {
  if (customer.creditLimit === null) return null;
  const { orders, shops } = await cols();
  const shop = await shops.findOne({ _id: customer.shopId });
  if (!shop?.creditEnabled) return null;
  const open = await orders.find({ shopId: customer.shopId, customerId: customer._id, payment: 'credit', status: { $in: ['placed', 'confirmed'] } });
  return Math.max(0, customer.creditLimit - customer.balance - open.reduce((sum, o) => sum + (o.total ?? 0), 0));
}

// ---- customer tools ----

const MAX_VERIFY_ATTEMPTS = 3;

async function verifyCustomer(call: CallSession, args: Args) {
  const { customers, calls } = await cols();
  const already = await verifiedCustomer(call);
  if (already) return { verified: true, name: already.name, note: 'Already verified on this call.' };
  const attempts = call.verifyAttempts ?? 0;
  if (attempts >= MAX_VERIFY_ATTEMPTS) {
    return { verified: false, reason: 'Too many attempts. Continue as an unverified caller: no credit, and the shopkeeper confirms the order.' };
  }
  const spoken = String(args.phrase ?? '').trim();
  if (!spoken) return { verified: false, reason: 'phrase is required' };
  const matches = (await customers.find({ shopId: call.shopId })).filter((c) => phraseMatches(c.phrase, spoken));
  if (matches.length !== 1) {
    call.verifyAttempts = attempts + 1;
    await calls.updateOne({ _id: call._id }, { $set: { verifyAttempts: call.verifyAttempts } });
    const left = MAX_VERIFY_ATTEMPTS - call.verifyAttempts;
    return {
      verified: false,
      attempts_left: left,
      instruction:
        left > 0
          ? 'That phrase did not match. Ask them to say it again, or continue as an unverified caller.'
          : 'No more attempts. Continue as an unverified caller: no credit, and the shopkeeper confirms the order.',
    };
  }
  const customer = matches[0];
  call.customerId = customer._id;
  await calls.updateOne({ _id: call._id }, { $set: { customerId: customer._id } });

  const offer = await shopOffer(call.shopId);
  const { mine } = await orderCounts(call.shopId, customer._id);
  const usual = [...mine.entries()]
    .sort((a, b) => b[1].times - a[1].times)
    .slice(0, 3)
    .flatMap(([listingId, m]) => {
      const o = offer.find((x) => x.listing._id === listingId);
      return o ? [{ ...describe(o, call.cart), usual_quantity: m.qty }] : [];
    });
  const credit = await creditAvailable(customer);
  return {
    verified: true,
    name: customer.name,
    credit_available_rupees: credit,
    usual_items: usual,
    instruction: usual.length
      ? `Greet ${customer.name} by name and offer their usual, e.g. "Your usual ${usual[0].name}, ${usual[0].usual_quantity}?" If it is out of stock, offer an in-stock alternative.`
      : `Greet ${customer.name} by name and ask what they need.`,
  };
}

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
  const { hits, english } = await rankAny(call, query, offer, 0.5, 5);
  if (hits.length === 0) {
    await recordMiss(call, missText(query, english));
    return {
      matches: [],
      searched_as: english.length ? english : undefined,
      instruction: `Nothing matching "${query}" is sold here. Tell the customer briefly; if they want ideas, call list_products. Then ask if they need anything else.`,
    };
  }
  // Same match score: this caller's usual first, then what the shop sells most.
  const { shop, mine } = await orderCounts(call.shopId, call.customerId);
  const ordered = [...hits].sort(
    (a, b) =>
      b.score - a.score ||
      (mine.get(b.item.listing._id)?.times ?? 0) - (mine.get(a.item.listing._id)?.times ?? 0) ||
      (shop.get(b.item.listing._id) ?? 0) - (shop.get(a.item.listing._id) ?? 0),
  );
  return {
    matches: ordered.map((h) => {
      const usual = mine.get(h.item.listing._id);
      return { ...describe(h.item, call.cart), ...(usual ? { customer_usually_orders: usual.qty } : {}) };
    }),
    instruction: hits.length > 1 ? 'If more than one size or brand fits, ask which one, suggesting the one the customer usually orders first.' : undefined,
  };
}

const LIST_LIMIT = 25;

/** "What do you have?": categories with examples, or the in-stock items of one category. */
async function listProducts(call: CallSession, args: Args) {
  const offer = await shopOffer(call.shopId);
  if (offer.length === 0) {
    return { shop_has_no_inventory: true, instruction: 'This shop has not loaded its inventory. Ask the customer what they need; you can still take it with add_to_order using item_name.' };
  }
  const available = offer.filter((o) => o.listing.qty === null || o.listing.qty > 0);
  const { shop } = await orderCounts(call.shopId);
  const popular = (a: OfferItem, b: OfferItem) => (shop.get(b.listing._id) ?? 0) - (shop.get(a.listing._id) ?? 0) || a.name.localeCompare(b.name);
  const categories = [...new Set(available.map((o) => o.category))];

  const wanted = String(args.category ?? '').trim();
  if (wanted) {
    const { hits } = await rankAny(call, wanted, categories.map((name) => ({ name })), 0.3, 1);
    const category = hits[0]?.item.name;
    if (category) {
      const items = available.filter((o) => o.category === category).sort(popular);
      return {
        category,
        count: items.length,
        items: items.slice(0, LIST_LIMIT).map((o) => describe(o, call.cart)),
        instruction: 'Name a few of the most popular ones with prices, in the call language, then ask what they would like.',
      };
    }
  }
  return {
    categories: categories.map((category) => {
      const items = available.filter((o) => o.category === category).sort(popular);
      return { category, count: items.length, examples: items.slice(0, 3).map((o) => displayName(o.product)) };
    }),
    instruction: 'Say the categories in the call language with one or two examples each, and ask which they want. Then call list_products with that category, or search_products for a specific item.',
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
    const { hits, english } = await rankAny(call, itemName, offer, 0.5, 5);
    if (hits.length === 0) {
      await recordMiss(call, missText(itemName, english));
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
  const customer = await verifiedCustomer(call);
  const customerName = customer?.name ?? (String(args.customer_name ?? '').trim() || 'Walk-in caller');
  const priced = call.cart.every((l) => l.price !== null);
  const total = priced ? call.cart.reduce((sum, l) => sum + (l.price ?? 0) * l.qty, 0) : null;

  const wantsCredit = args.use_credit === true || args.use_credit === 'true';
  if (wantsCredit) {
    let why: string | null = null;
    if (!customer) why = 'only verified customers can use credit';
    else if (total === null) why = 'some items have no price';
    else {
      const left = await creditAvailable(customer);
      if (left === null) why = 'this customer has no credit at this shop';
      else if (total > left) why = `only ${left} rupees of credit is left`;
    }
    if (why) return { placed: false, reason: `Credit not possible: ${why}. Ask if they will pay on delivery instead, then call place_order with use_credit false.` };
  }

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

  const order: Order = {
    _id: newId(),
    shopId: call.shopId,
    number: await nextOrderNumber(call.shopId),
    customerName,
    customerId: customer?._id,
    verified: Boolean(customer),
    payment: wantsCredit ? 'credit' : 'pay_on_delivery',
    needsConfirmation: !customer || call.cart.some((l) => l.stock === 'not_checked'),
    note: String(args.note ?? '').trim() || undefined,
    lines: call.cart,
    total,
    status: 'placed',
    source: call.source === 'phone' ? 'phone_call' : 'simulated_call',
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
    payment: order.payment,
    needs_shopkeeper_confirmation: order.needsConfirmation,
  };
}

// ---- shopkeeper tools ----

async function listOrders(call: CallSession, args: Args) {
  const status = args.status === 'all' ? 'all' : 'open';
  const { orders } = await cols();
  // Open orders oldest first (the packing queue); all orders newest first.
  const rows = await orders.find(
    status === 'all' ? { shopId: call.shopId } : { shopId: call.shopId, status: { $in: ['placed', 'confirmed'] } },
    { sort: { createdAt: status === 'all' ? -1 : 1 }, limit: 20 },
  );
  return { status, count: rows.length, orders: rows.map(orderView) };
}

function orderView(o: Order) {
  return {
    order_number: o.number,
    customer: o.customerName,
    verified: o.verified ?? false,
    status: o.status,
    needs_confirmation: Boolean(o.needsConfirmation) && o.status === 'placed',
    payment: o.payment ?? 'pay_on_delivery',
    placed_at: o.createdAt,
    items: o.lines.map((l) => `${l.qty} × ${l.name}${l.stock === 'not_checked' ? ' (availability not checked)' : ''}`),
    total: rupees(o.total),
    note: o.note,
  };
}

function orderNumber(args: Args) {
  const n = Number(String(args.order_number ?? '').replace(/[^0-9]/g, ''));
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function getOrder(call: CallSession, args: Args) {
  const number = orderNumber(args);
  if (!number) return { error: 'order_number is required' };
  const o = await (await cols()).orders.findOne({ shopId: call.shopId, number });
  return o ? orderView(o) : { error: `No order #${number}` };
}

async function confirmOrderTool(call: CallSession, args: Args) {
  const number = orderNumber(args);
  if (!number) return { error: 'order_number is required' };
  const r = await confirmOrder(call.shopId, { number });
  return r.ok ? { confirmed: true, order: orderView(r.order) } : { confirmed: false, reason: r.reason };
}

async function fulfilOrderTool(call: CallSession, args: Args) {
  const number = orderNumber(args);
  if (!number) return { error: 'order_number is required' };
  const r = await fulfilOrder(call.shopId, { number });
  return r.ok
    ? { fulfilled: true, order_number: number, added_to_customer_credit: r.order.payment === 'credit' ? rupees(r.order.total) : null }
    : { fulfilled: false, reason: r.reason };
}

async function cancelOrderTool(call: CallSession, args: Args) {
  const number = orderNumber(args);
  if (!number) return { error: 'order_number is required' };
  const r = await cancelOrder(call.shopId, { number });
  return r.ok ? { cancelled: true, order_number: number, note: 'Tracked stock was put back.' } : { cancelled: false, reason: r.reason };
}

// ---- shopkeeper analytics tools ----

async function dailySummary(call: CallSession, args: Args) {
  const day = args.day === 'yesterday' ? 'yesterday' : 'today';
  const { start, end } = istDay(new Date(), day === 'yesterday' ? 1 : 0);
  const rows = await (await cols()).orders.find({ shopId: call.shopId });
  return { day, ...summarize(rows.filter((o) => o.createdAt >= start && o.createdAt < end)) };
}

function windowDays(v: unknown, fallback: number) {
  const n = Math.floor(Number(v ?? fallback));
  return Number.isFinite(n) && n >= 1 && n <= 365 ? n : fallback;
}

async function topMissedItems(call: CallSession, args: Args) {
  const days = windowDays(args.days, 7);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const misses = (await (await cols()).misses.find({ shopId: call.shopId })).filter((m) => m.at >= since);
  const items = topMissed(misses);
  return {
    days,
    items,
    instruction: items.length ? 'These were asked for but not sold here. Suggest stocking the top ones; find_product checks the catalog.' : 'Nothing was missed.',
  };
}

async function topCustomersTool(call: CallSession, args: Args) {
  const days = windowDays(args.days, 30);
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows = (await (await cols()).orders.find({ shopId: call.shopId })).filter((o) => o.createdAt >= since);
  return { days, ...rankCustomers(rows, new Date()) };
}


// ---- shopkeeper inventory tools ----

const MAX_QTY = 100000;

function wholeQty(v: unknown, min: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= min && n <= MAX_QTY ? n : null;
}

function optionalPrice(v: unknown) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Matches in this shop's stock first, then catalog products the shop doesn't list yet. */
async function findProduct(call: CallSession, args: Args) {
  const query = String(args.query ?? '').trim();
  if (!query) return { error: 'query is required' };
  const offer = await shopOffer(call.shopId);
  const listed = new Set(offer.map((o) => o.product._id));
  const { products } = await cols();
  const catalog = (await products.find({ shopId: null })).filter((p) => !listed.has(p._id));
  const [shopHits, catalogHits] = await Promise.all([rankAny(call, query, offer, 0.5, 5), rankAny(call, query, catalog, 0.5, 5)]);
  const inShop = shopHits.hits.map((h) => ({
    item_id: h.item.listing._id,
    name: displayName(h.item.product),
    stock: h.item.listing.qty === null ? 'not tracked' : h.item.listing.qty,
    price_rupees: h.item.listing.price,
  }));
  const fromCatalog = catalogHits.hits.map((h) => ({
    catalog_id: h.item._id,
    name: displayName(h.item),
    mrp_rupees: h.item.mrp ?? null,
  }));
  return {
    in_your_shop: inShop,
    in_catalog_not_yet_stocked: fromCatalog,
    instruction:
      inShop.length + fromCatalog.length === 0
        ? 'Nothing matches. Confirm the name and pack size with the shopkeeper, then call add_new_product.'
        : inShop.length + fromCatalog.length > 1
          ? 'If more than one fits, ask which one (name the pack sizes). Then call update_stock with its item_id or catalog_id.'
          : 'Call update_stock with this item_id or catalog_id.',
  };
}

/** mode "add": received more stock; mode "set": the shopkeeper counted this many in total. */
async function updateStock(call: CallSession, args: Args) {
  const mode = args.mode === 'set' ? 'set' : 'add';
  const quantity = wholeQty(args.quantity, mode === 'set' ? 0 : 1);
  if (quantity === null) return { updated: false, reason: `quantity must be a whole number from ${mode === 'set' ? 0 : 1} to ${MAX_QTY}` };
  const price = optionalPrice(args.price);
  if (price === null) return { updated: false, reason: 'price must be a number of 0 or more' };
  const { listings, products } = await cols();
  const itemId = typeof args.item_id === 'string' ? args.item_id.trim() : '';
  const catalogId = typeof args.catalog_id === 'string' ? args.catalog_id.trim() : '';

  if (itemId) {
    const listing = await listings.findOne({ _id: itemId, shopId: call.shopId });
    if (!listing) return { updated: false, reason: 'Unknown item_id. Call find_product first.' };
    const product = await products.findOne({ _id: listing.productId });
    const qty = mode === 'set' ? quantity : (listing.qty ?? 0) + quantity;
    await listings.updateOne(
      { _id: listing._id },
      { $set: { qty, ...(price !== undefined ? { price } : {}), updatedAt: now() } },
    );
    return { updated: true, item: product ? displayName(product) : 'item', stock_now: qty, price_rupees: price ?? listing.price };
  }

  if (catalogId) {
    const product = await products.findOne({ _id: catalogId, shopId: null });
    if (!product) return { updated: false, reason: 'Unknown catalog_id. Call find_product first.' };
    const existing = await listings.findOne({ shopId: call.shopId, productId: product._id });
    if (existing) return updateStock(call, { ...args, item_id: existing._id, catalog_id: undefined });
    const listing: Listing = {
      _id: newId(),
      shopId: call.shopId,
      productId: product._id,
      price: price ?? product.mrp ?? null,
      qty: quantity,
      updatedAt: now(),
    };
    await listings.insertOne(listing);
    return { updated: true, newly_listed: true, item: displayName(product), stock_now: quantity, price_rupees: listing.price };
  }

  return { updated: false, reason: 'Give item_id or catalog_id from find_product.' };
}

/** A product only this shop sells. Refuses near-duplicates unless confirm_new is true. */
async function addNewProduct(call: CallSession, args: Args) {
  const name = String(args.name ?? '').trim();
  if (!name) return { created: false, reason: 'name is required' };
  const quantity = wholeQty(args.quantity ?? 0, 0);
  if (quantity === null) return { created: false, reason: `quantity must be a whole number from 0 to ${MAX_QTY}` };
  const price = optionalPrice(args.price);
  if (price === null) return { created: false, reason: 'price must be a number of 0 or more' };
  const variant = String(args.variant ?? '').trim() || undefined;
  const brand = String(args.brand ?? '').trim() || undefined;

  const confirmed = args.confirm_new === true || args.confirm_new === 'true';
  if (!confirmed) {
    const similar = await findProduct(call, { query: [brand, name, variant].filter(Boolean).join(' ') });
    const inShop = 'in_your_shop' in similar ? (similar.in_your_shop ?? []) : [];
    const inCatalog = 'in_catalog_not_yet_stocked' in similar ? (similar.in_catalog_not_yet_stocked ?? []) : [];
    if (inShop.length || inCatalog.length) {
      return {
        created: false,
        reason: 'Similar products exist. Ask the shopkeeper if it is one of these; if not, call add_new_product again with confirm_new true.',
        in_your_shop: inShop,
        in_catalog_not_yet_stocked: inCatalog,
      };
    }
  }

  const { products, listings } = await cols();
  const category = String(args.category ?? '');
  const product: Product = {
    _id: newId(),
    shopId: call.shopId,
    name,
    brand,
    variant,
    category: (CATEGORIES as readonly string[]).includes(category) ? category : 'Other',
    mrp: price,
    aliases: [],
    createdBy: call.userId,
    createdAt: now(),
  };
  await products.insertOne(product);
  await listings.insertOne({ _id: newId(), shopId: call.shopId, productId: product._id, price: price ?? null, qty: quantity, updatedAt: now() });
  return { created: true, item: displayName(product), stock_now: quantity, price_rupees: price ?? null, note: 'Added as a product only this shop sells.' };
}

const IMPL: Record<ToolName, (call: CallSession, args: Args) => Promise<unknown>> = {
  verify_customer: verifyCustomer,
  search_products: searchProducts,
  list_products: listProducts,
  add_to_order: addToOrder,
  remove_from_order: removeFromOrder,
  view_order: viewOrder,
  place_order: placeOrder,
  list_orders: listOrders,
  get_order: getOrder,
  confirm_order: confirmOrderTool,
  mark_fulfilled: fulfilOrderTool,
  cancel_order: cancelOrderTool,
  daily_summary: dailySummary,
  top_missed_items: topMissedItems,
  top_customers: topCustomersTool,
  find_product: findProduct,
  update_stock: updateStock,
  add_new_product: addNewProduct,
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
