import { mkdirSync } from 'fs';
import { dirname } from 'path';
import type { Doc } from '../types';
import { applyUpdate, compare, matches } from './query';
import { DuplicateKeyError, UNIQUE, type Coll, type Store } from './store';

/**
 * Local fallback: one table per collection, one JSON document per row,
 * using Node's built-in `node:sqlite` (no native build step). Queries run in
 * memory, which is fine at local-dev sizes. DatabaseSync is synchronous, so
 * each read-modify-write below can't interleave with another request.
 */

type SqliteDb = {
  exec(sql: string): void;
  close(): void;
  prepare(sql: string): {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): unknown;
  };
};

function loadSqlite(): { DatabaseSync: new (path: string) => SqliteDb } {
  // getBuiltinModule keeps the bundler from trying to resolve `node:sqlite`.
  const mod = process.getBuiltinModule?.('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDb } | undefined;
  if (!mod) throw new Error('node:sqlite needs Node 22.13 or newer');
  return mod;
}

function wrap<T extends Doc>(db: SqliteDb, name: string): Coll<T> {
  const table = `"${name.replace(/"/g, '')}"`;
  db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, doc TEXT NOT NULL)`);
  const all = () => (db.prepare(`SELECT doc FROM ${table}`).all() as { doc: string }[]).map((r) => JSON.parse(r.doc) as T);
  const put = db.prepare(`INSERT OR REPLACE INTO ${table} (id, doc) VALUES (?, ?)`);
  const del = db.prepare(`DELETE FROM ${table} WHERE id = ?`);

  const checkUnique = (docs: T[], existing: T[]) => {
    for (const keys of UNIQUE[name] ?? []) {
      const sig = (d: T) => JSON.stringify(keys.map((k) => (d as Record<string, unknown>)[k]));
      const seen = new Map(existing.map((d) => [sig(d), d._id]));
      for (const d of docs) {
        const owner = seen.get(sig(d));
        if (owner !== undefined && owner !== d._id) throw new DuplicateKeyError(name, keys);
        seen.set(sig(d), d._id);
      }
    }
  };

  const insert = (docs: T[]) => {
    const existing = all();
    const ids = new Set(existing.map((d) => d._id));
    for (const d of docs) if (ids.has(d._id)) throw new DuplicateKeyError(name, ['_id']);
    checkUnique(docs, existing);
    db.exec('BEGIN');
    try {
      for (const d of docs) put.run(d._id, JSON.stringify(d));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  return {
    findOne: async (f) => all().find((d) => matches(d, f)) ?? null,
    find: async (f, o) => {
      let rows = all().filter((d) => matches(d, f));
      if (o?.sort) rows = rows.sort(compare(o.sort));
      return o?.limit ? rows.slice(0, o.limit) : rows;
    },
    count: async (f) => all().filter((d) => matches(d, f)).length,
    insertOne: async (d) => insert([d]),
    insertMany: async (ds) => insert(ds),
    updateOne: async (f, u) => {
      const rows = all();
      const hit = rows.find((d) => matches(d, f));
      if (!hit) return false;
      const next = applyUpdate(hit, u);
      checkUnique([next], rows);
      put.run(next._id, JSON.stringify(next));
      return true;
    },
    deleteOne: async (f) => {
      const hit = all().find((d) => matches(d, f));
      if (!hit) return false;
      del.run(hit._id);
      return true;
    },
    deleteMany: async (f) => {
      const hits = all().filter((d) => matches(d, f));
      for (const h of hits) del.run(h._id);
      return hits.length;
    },
  };
}

export function openSqlite(path: string): Store {
  mkdirSync(dirname(path), { recursive: true });
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE IF NOT EXISTS counters (id TEXT PRIMARY KEY, seq INTEGER NOT NULL)');
  const cache = new Map<string, Coll<Doc>>();
  return {
    kind: 'sqlite',
    where: `SQLite file ${path}`,
    coll: <T extends Doc>(name: string) => {
      if (!cache.has(name)) cache.set(name, wrap<Doc>(db, name));
      return cache.get(name) as unknown as Coll<T>;
    },
    increment: async (key) => {
      db.prepare('INSERT INTO counters (id, seq) VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET seq = seq + 1').run(key);
      return (db.prepare('SELECT seq FROM counters WHERE id = ?').get(key) as { seq: number }).seq;
    },
    close: async () => db.close(),
  };
}
