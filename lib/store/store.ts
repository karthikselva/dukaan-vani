import type { Doc } from '../types';
import type { Filter, Sort, Update } from './query';

export type { Filter, Sort, Update };

/** What the app needs from a collection; implemented for MongoDB and SQLite. */
export interface Coll<T extends Doc> {
  findOne(filter: Filter<T>): Promise<T | null>;
  find(filter: Filter<T>, opts?: { sort?: Sort<T>; limit?: number }): Promise<T[]>;
  count(filter: Filter<T>): Promise<number>;
  /** Throws DuplicateKeyError when a unique key is taken. */
  insertOne(doc: T): Promise<void>;
  insertMany(docs: T[]): Promise<void>;
  /** Updates the first match; returns whether one matched. */
  updateOne(filter: Filter<T>, update: Update<T>): Promise<boolean>;
  deleteOne(filter: Filter<T>): Promise<boolean>;
  deleteMany(filter: Filter<T>): Promise<number>;
}

export interface Store {
  kind: 'mongodb' | 'sqlite';
  /** Human-readable location, for the status banner. */
  where: string;
  coll<T extends Doc>(name: string): Coll<T>;
  /** Atomic counter (per-shop order numbers). */
  increment(key: string): Promise<number>;
  close(): Promise<void>;
}

export class DuplicateKeyError extends Error {
  constructor(collection: string, keys: string[]) {
    super(`Duplicate ${keys.join('+')} in ${collection}`);
  }
}

/** Unique keys, enforced by both backends. */
export const UNIQUE: Record<string, string[][]> = {
  users: [['email']],
  shop_members: [['shopId', 'email']],
  listings: [['shopId', 'productId']],
  call_sessions: [['token']],
  orders: [['shopId', 'number']],
};
