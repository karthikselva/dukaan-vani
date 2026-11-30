/**
 * Types for the subset of MongoDB's query language this app uses. They are
 * passed straight through to the MongoDB driver.
 */

export type Ops<V> = { $in?: V[]; $ne?: V; $gte?: number; $lte?: number; $gt?: number };
export type Filter<T> = { [K in keyof T]?: T[K] | Ops<T[K]> };
export type Sort<T> = { [K in keyof T]?: 1 | -1 };
export interface Update<T> {
  $set?: Partial<T>;
  $inc?: { [K in keyof T]?: number };
  $push?: { [K in keyof T]?: unknown };
}
