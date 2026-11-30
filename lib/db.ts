import 'server-only';
import { randomBytes } from 'crypto';
import { openMongo } from './store/mongo';
import { DuplicateKeyError, type Store } from './store/store';
import type { CallSession, Customer, DemandMiss, DeviceSettingsDoc, Doc, Listing, Order, Product, Shop, ShopMember, User } from './types';
import products from '@/seed/products.json';
import shops from '@/seed/shops.json';
import members from '@/seed/shop_members.json';
import users from '@/seed/users.json';
import listings from '@/seed/listings.json';
import customers from '@/seed/customers.json';
import seedOrders from '@/seed/orders.json';
import misses from '@/seed/demand_misses.json';

/**
 * MongoDB is the only backend: MONGODB_URI is required, database MONGODB_DB
 * (default "dukaanvani"). Connected once per server process; if the URI is
 * missing or unreachable, store() rejects and the next request retries.
 * Seed data in seed/*.json is applied as numbered versions (see migrate), so
 * an existing database only receives what was added since it was seeded.
 */

const g = globalThis as unknown as { dukaanStore?: Promise<Store> };

export const SEED = { users, shops, shop_members: members, products, listings, customers, orders: seedOrders, demand_misses: misses } as unknown as {
  users: User[];
  shops: Shop[];
  shop_members: ShopMember[];
  products: Product[];
  listings: Listing[];
  customers: Customer[];
  /** Without `number`; assigned from the shop's counter when loaded. */
  orders: Omit<Order, 'number'>[];
  demand_misses: DemandMiss[];
};

async function open(): Promise<Store> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('[db] MONGODB_URI is not set. Point it at a MongoDB server, e.g. mongodb://localhost:27017');
  let store: Store;
  try {
    store = await openMongo(uri, process.env.MONGODB_DB || 'dukaanvani');
  } catch (e) {
    throw new Error(`[db] MongoDB unreachable: ${e instanceof Error ? e.message : e}`, { cause: e });
  }
  await migrate(store);
  console.log(`[db] Using ${store.where}`);
  return store;
}

const SEED_VERSION = 2;

/** Inserts seed docs whose _id is not there yet; tolerates a concurrent instance doing the same. */
async function insertMissing<T extends Doc>(store: Store, name: string, rows: T[]) {
  const coll = store.coll<T>(name);
  const have = new Set((await coll.find({ _id: { $in: rows.map((r) => r._id) } } as never)).map((r) => r._id));
  const fresh = rows.filter((r) => !have.has(r._id));
  for (const r of fresh) {
    try {
      await coll.insertOne(r);
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
    }
  }
  return fresh;
}

/**
 * v1: users, shops, admins, catalog, listings (only into an empty database).
 * v2: customers with phrases, past orders, unmet demand, shop credit setting,
 *     and catalog products added since v1.
 */
async function migrate(store: Store) {
  const meta = store.coll<Doc & { version: number }>('meta');
  const users = store.coll<User>('users');
  const recorded = (await meta.findOne({ _id: 'seed' }))?.version;
  let version = recorded ?? ((await users.count({})) > 0 ? 1 : 0);
  if (version >= SEED_VERSION) return;

  if (version < 1) {
    for (const name of ['users', 'shops', 'shop_members', 'products', 'listings'] as const) {
      await insertMissing(store, name, SEED[name] as Doc[]);
    }
    version = 1;
  }
  if (version < 2) {
    await insertMissing(store, 'products', SEED.products.filter((p) => p.shopId === null));
    const shopsColl = store.coll<Shop>('shops');
    for (const s of SEED.shops) {
      await shopsColl.updateOne({ _id: s._id, creditEnabled: null } as never, { $set: { creditEnabled: Boolean(s.creditEnabled) } });
    }
    await insertMissing(store, 'customers', SEED.customers);
    await insertMissing(store, 'demand_misses', SEED.demand_misses);
    // Number seed orders from each shop's counter, oldest first, so they never clash with live ones.
    const ordersColl = store.coll<Order>('orders');
    const have = new Set((await ordersColl.find({ _id: { $in: SEED.orders.map((o) => o._id) } } as never)).map((o) => o._id));
    for (const o of [...SEED.orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (have.has(o._id)) continue;
      try {
        await ordersColl.insertOne({ ...o, number: await store.increment(`order:${o.shopId}`) });
      } catch (e) {
        if (!(e instanceof DuplicateKeyError)) throw e;
      }
    }
    version = 2;
  }
  if (recorded === undefined) await meta.insertOne({ _id: 'seed', version }).catch(() => meta.updateOne({ _id: 'seed' }, { $set: { version } }));
  else await meta.updateOne({ _id: 'seed' }, { $set: { version } });
  console.log(`[db] Seed data at version ${version}`);
}

export function store() {
  g.dukaanStore ??= open().catch((e) => {
    g.dukaanStore = undefined; // retry on the next request
    throw e;
  });
  return g.dukaanStore;
}

export async function cols() {
  const s = await store();
  return {
    users: s.coll<User>('users'),
    shops: s.coll<Shop>('shops'),
    members: s.coll<ShopMember>('shop_members'),
    products: s.coll<Product>('products'),
    listings: s.coll<Listing>('listings'),
    calls: s.coll<CallSession>('call_sessions'),
    orders: s.coll<Order>('orders'),
    misses: s.coll<DemandMiss>('demand_misses'),
    customers: s.coll<Customer>('customers'),
    deviceSettings: s.coll<DeviceSettingsDoc>('device_settings'),
  };
}

export async function nextOrderNumber(shopId: string) {
  return (await store()).increment(`order:${shopId}`);
}

/** Mongo-compatible 24-hex id. */
export function newId() {
  const ts = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  return ts + randomBytes(8).toString('hex');
}

export function isId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{24}$/.test(v);
}

export const now = () => new Date().toISOString();
