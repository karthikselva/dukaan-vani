import { MongoClient, MongoServerError, type Collection, type Db } from 'mongodb';
import type { Doc } from '../types';
import { DuplicateKeyError, UNIQUE, type Coll, type Store } from './store';

function wrap<T extends Doc>(name: string, c: Collection<T>): Coll<T> {
  // Our Filter/Update shapes are a subset of Mongo's, so they pass straight through.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const dup = (e: unknown) => {
    if (e instanceof MongoServerError && e.code === 11000) {
      return new DuplicateKeyError(name, Object.keys(e.keyPattern ?? {}));
    }
    return e;
  };
  return {
    findOne: (f) => c.findOne(f as any, { projection: {} }) as Promise<T | null>,
    find: (f, o) => {
      let cur = c.find(f as any);
      if (o?.sort) cur = cur.sort(o.sort as any);
      if (o?.limit) cur = cur.limit(o.limit);
      return cur.toArray() as Promise<T[]>;
    },
    count: (f) => c.countDocuments(f as any),
    insertOne: async (d) => {
      try {
        await c.insertOne(d as any);
      } catch (e) {
        throw dup(e);
      }
    },
    insertMany: async (ds) => {
      if (ds.length === 0) return;
      try {
        await c.insertMany(ds as any);
      } catch (e) {
        throw dup(e);
      }
    },
    updateOne: async (f, u) => (await c.updateOne(f as any, u as any)).matchedCount > 0,
    deleteOne: async (f) => (await c.deleteOne(f as any)).deletedCount > 0,
    deleteMany: async (f) => (await c.deleteMany(f as any)).deletedCount,
  };
}

/** Connects or throws within ~5 s, so a bad URI falls back to SQLite quickly. */
export async function openMongo(uri: string, dbName: string): Promise<Store> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000 });
  await client.connect();
  const db: Db = client.db(dbName);
  await db.command({ ping: 1 });
  await Promise.all(
    Object.entries(UNIQUE).flatMap(([coll, keys]) =>
      keys.map((k) => db.collection(coll).createIndex(Object.fromEntries(k.map((f) => [f, 1])), { unique: true })),
    ),
  );
  await Promise.all([
    db.collection('products').createIndex({ shopId: 1 }),
    db.collection('orders').createIndex({ shopId: 1, createdAt: -1 }),
    db.collection('shop_members').createIndex({ email: 1 }),
  ]);
  const counters = db.collection<{ _id: string; seq: number }>('counters');
  return {
    kind: 'mongodb',
    where: `MongoDB database "${dbName}"`,
    coll: <T extends Doc>(name: string) => wrap<T>(name, db.collection<T>(name)),
    increment: async (key) => {
      const doc = await counters.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
      return doc!.seq;
    },
    close: () => client.close(),
  };
}
