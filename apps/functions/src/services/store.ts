import type { Tx } from "./transactional.js";

export interface ListQuery {
  whereEq?: [field: string, value: string | number | boolean];
  orderBy: string;
  direction?: "asc" | "desc";
  /** Keyset cursor: [orderBy value, document id] of the last returned row. */
  after?: [string | number, string];
  limit: number;
}

/** Path-based document store; Firestore in production, in-memory in unit tests. */
export interface DocStore {
  runTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  get(path: string): Promise<Record<string, unknown> | null>;
  list(collectionPath: string, q: ListQuery): Promise<Array<{ id: string; data: Record<string, unknown> }>>;
}

/** Private blob storage. Keys are server-generated; callers never supply paths. */
export interface BlobStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  /** Removes the object; a missing object is not an error (purge is repeatable). */
  delete(key: string): Promise<void>;
}
