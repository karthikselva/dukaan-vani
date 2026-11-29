/**
 * The subset of MongoDB's query language this app uses, implemented in
 * memory for the SQLite backend. Mongo receives the same objects natively,
 * so anything written here must mean the same thing in Mongo.
 */

export type Ops<V> = { $in?: V[]; $ne?: V; $gte?: number; $lte?: number; $gt?: number };
export type Filter<T> = { [K in keyof T]?: T[K] | Ops<T[K]> };
export type Sort<T> = { [K in keyof T]?: 1 | -1 };
export interface Update<T> {
  $set?: Partial<T>;
  $inc?: { [K in keyof T]?: number };
  $push?: { [K in keyof T]?: unknown };
}

function isOps(v: unknown): v is Ops<unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).some((k) => k.startsWith('$'));
}

function eq(a: unknown, b: unknown) {
  // Mongo: { field: null } also matches a missing field.
  if (b === null) return a === null || a === undefined;
  return a === b;
}

export function matches<T>(doc: T, filter: Filter<T>): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    const value = (doc as Record<string, unknown>)[key];
    if (isOps(cond)) {
      if (cond.$in && !cond.$in.some((x) => eq(value, x))) return false;
      if ('$ne' in cond && eq(value, cond.$ne)) return false;
      if (cond.$gte !== undefined && !(typeof value === 'number' && value >= cond.$gte)) return false;
      if (cond.$gt !== undefined && !(typeof value === 'number' && value > cond.$gt)) return false;
      if (cond.$lte !== undefined && !(typeof value === 'number' && value <= cond.$lte)) return false;
    } else if (!eq(value, cond)) {
      return false;
    }
  }
  return true;
}

export function applyUpdate<T>(doc: T, update: Update<T>): T {
  const next = { ...doc } as Record<string, unknown>;
  for (const [k, v] of Object.entries(update.$set ?? {})) next[k] = v;
  for (const [k, v] of Object.entries(update.$inc ?? {})) next[k] = ((next[k] as number) ?? 0) + (v as number);
  for (const [k, v] of Object.entries(update.$push ?? {})) next[k] = [...((next[k] as unknown[]) ?? []), v];
  return next as T;
}

export function compare<T>(sort: Sort<T>) {
  return (a: T, b: T) => {
    for (const [k, dir] of Object.entries(sort) as [string, 1 | -1][]) {
      const x = (a as Record<string, unknown>)[k] as string | number;
      const y = (b as Record<string, unknown>)[k] as string | number;
      if (x === y) continue;
      if (x === undefined || x === null) return 1;
      if (y === undefined || y === null) return -1;
      return (x < y ? -1 : 1) * dir;
    }
    return 0;
  };
}
