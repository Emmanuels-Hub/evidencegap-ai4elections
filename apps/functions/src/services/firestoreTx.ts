import { FieldPath, type Firestore, type Query } from "firebase-admin/firestore";
import type { DocStore, ListQuery } from "./store.js";
import type { Tx } from "./transactional.js";

/**
 * Firestore-backed DocStore. Writes made through Tx are buffered and applied after the callback's reads, because
 * Firestore transactions require every read to happen before any write. Consequence: a transaction cannot read
 * its own buffered writes (services never need to).
 */
export class FirestoreStore implements DocStore {
  constructor(private readonly db: Firestore) {}

  runTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (t) => {
      const writes: Array<[string, Record<string, unknown> | null]> = []; // null = delete
      const tx: Tx = {
        get: async (path) => {
          const s = await t.get(this.db.doc(path));
          return s.exists ? (s.data() as Record<string, unknown>) : null;
        },
        set: (path, data) => { writes.push([path, data]); },
        delete: (path) => { writes.push([path, null]); },
      };
      const result = await fn(tx);
      for (const [path, data] of writes) { if (data === null) t.delete(this.db.doc(path)); else t.set(this.db.doc(path), data); }
      return result;
    });
  }

  async get(path: string): Promise<Record<string, unknown> | null> {
    const s = await this.db.doc(path).get();
    return s.exists ? (s.data() as Record<string, unknown>) : null;
  }

  async list(collectionPath: string, q: ListQuery): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
    let query: Query = this.db.collection(collectionPath);
    if (q.whereEq) query = query.where(q.whereEq[0], "==", q.whereEq[1]);
    query = query.orderBy(q.orderBy, q.direction ?? "asc").orderBy(FieldPath.documentId(), q.direction ?? "asc");
    if (q.after) query = query.startAfter(q.after[0], q.after[1]);
    const snap = await query.limit(q.limit).get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  }
}
