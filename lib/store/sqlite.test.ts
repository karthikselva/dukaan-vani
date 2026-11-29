import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { openSqlite } from './sqlite.ts';
import { DuplicateKeyError } from './store.ts';
import { matches } from './query.ts';

type Row = { _id: string; shopId: string | null; qty: number | null; name: string; tags?: string[] };

function withStore(fn: (s: ReturnType<typeof openSqlite>) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dv-'));
    const s = openSqlite(join(dir, 'test.sqlite'));
    try {
      await fn(s);
    } finally {
      await s.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('filter semantics match Mongo for null, $in, $ne, $gte', () => {
  const doc = { _id: 'a', shopId: null, qty: 5, name: 'x' };
  assert.ok(matches(doc, { shopId: null }));
  assert.ok(matches({ _id: 'b', qty: 1 } as Row, { shopId: null }), 'missing field matches null');
  assert.ok(!matches(doc, { shopId: { $ne: null } }));
  assert.ok(matches(doc, { _id: { $in: ['a', 'z'] } }));
  assert.ok(matches(doc, { qty: { $gte: 5 } }));
  assert.ok(!matches(doc, { qty: { $gte: 6 } }));
  assert.ok(!matches({ ...doc, qty: null }, { qty: { $gte: 0 } }), 'null qty never satisfies $gte');
});

test('insert, find, sort, update, delete', withStore(async (s) => {
  const c = s.coll<Row>('products');
  await c.insertMany([
    { _id: '1', shopId: null, qty: 3, name: 'b' },
    { _id: '2', shopId: 's1', qty: null, name: 'a' },
    { _id: '3', shopId: null, qty: 0, name: 'c' },
  ]);
  assert.deepEqual((await c.find({ shopId: null }, { sort: { name: -1 } })).map((r) => r._id), ['3', '1']);
  assert.equal(await c.count({}), 3);
  assert.ok(await c.updateOne({ _id: '1', qty: { $gte: 2 } }, { $inc: { qty: -2 }, $push: { tags: 'sold' } }));
  assert.ok(!(await c.updateOne({ _id: '1', qty: { $gte: 2 } }, { $inc: { qty: -2 } })), 'conditional update refuses when short');
  assert.deepEqual(await c.findOne({ _id: '1' }), { _id: '1', shopId: null, qty: 1, name: 'b', tags: ['sold'] });
  assert.equal(await c.deleteMany({ shopId: null }), 2);
  assert.equal(await c.count({}), 1);
}));

test('unique keys are enforced', withStore(async (s) => {
  const m = s.coll<{ _id: string; shopId: string; email: string }>('shop_members');
  await m.insertOne({ _id: '1', shopId: 's', email: 'a@x.in' });
  await assert.rejects(m.insertOne({ _id: '2', shopId: 's', email: 'a@x.in' }), DuplicateKeyError);
  await m.insertOne({ _id: '3', shopId: 't', email: 'a@x.in' });
}));

test('counters increment per key', withStore(async (s) => {
  assert.equal(await s.increment('order:a'), 1);
  assert.equal(await s.increment('order:a'), 2);
  assert.equal(await s.increment('order:b'), 1);
}));
