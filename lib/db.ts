import 'server-only';
import { randomBytes } from 'crypto';
import { join } from 'path';
import { openMongo } from './store/mongo';
import { openSqlite } from './store/sqlite';
import type { Store } from './store/store';
import type { CallSession, DemandMiss, Doc, Listing, Order, Product, Shop, ShopMember, User } from './types';
import products from '@/seed/products.json';
import shops from '@/seed/shops.json';
import members from '@/seed/shop_members.json';
import users from '@/seed/users.json';
import listings from '@/seed/listings.json';

/**
 * Backend choice, once per server process:
 *   MONGODB_URI set and reachable -> MongoDB (database MONGODB_DB, default "dukaanvani")
 *   otherwise                     -> SQLite at .data/dukaanvani.sqlite (or SQLITE_PATH)
 * An empty database gets the seed data in seed/*.json.
 */

const g = globalThis as unknown as { dukaanStore?: Promise<Store> };

export const SEED = { users, shops, shop_members: members, products, listings } as unknown as {
  users: User[];
  shops: Shop[];
  shop_members: ShopMember[];
  products: Product[];
  listings: Listing[];
};

async function open(): Promise<Store> {
  const uri = process.env.MONGODB_URI;
  let store: Store | null = null;
  if (uri) {
    try {
      store = await openMongo(uri, process.env.MONGODB_DB || 'dukaanvani');
    } catch (e) {
      console.warn(`[db] MongoDB unreachable (${e instanceof Error ? e.message : e}); falling back to SQLite.`);
    }
  }
  store ??= openSqlite(process.env.SQLITE_PATH || join(process.cwd(), '.data', 'dukaanvani.sqlite'));
  await seedIfEmpty(store);
  console.log(`[db] Using ${store.where}`);
  return store;
}

async function seedIfEmpty(store: Store) {
  if ((await store.coll<User>('users').count({})) > 0) return;
  for (const [name, rows] of Object.entries(SEED)) await store.coll<Doc>(name).insertMany(rows as Doc[]);
  console.log('[db] Empty database: loaded seed/*.json');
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
