import type { BlobStore, DocStore, ListQuery } from "../../apps/functions/src/services/store";
import type { Tx } from "../../apps/functions/src/services/transactional";
import type { Deps } from "../../apps/functions/src/http/handlers";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import type { AiProvider } from "../../apps/functions/src/providers/types";

/** Firestore rejects an array that directly contains another array. Fail the same way in tests so the in-memory store cannot hide it. */
function assertFirestoreShape(v: unknown, path = "$"): void {
  if (Array.isArray(v)) {
    v.forEach((x, i) => {
      if (Array.isArray(x)) throw new Error(`Firestore does not support nested arrays (at ${path}[${i}])`);
      assertFirestoreShape(x, `${path}[${i}]`);
    });
  } else if (v !== null && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) assertFirestoreShape(x, `${path}.${k}`);
  }
}

/** In-memory DocStore. Transactions are serialised and buffer writes until the callback finishes, like Firestore. */
export class MemoryStore implements DocStore {
  readonly docs = new Map<string, Record<string, unknown>>();
  private chain: Promise<unknown> = Promise.resolve();

  runTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const run = async () => {
      const writes: Array<[string, Record<string, unknown> | null]> = []; // null = delete
      const tx: Tx = {
        get: async (p) => { const d = this.docs.get(p); return d ? structuredClone(d) : null; },
        set: (p, d) => { assertFirestoreShape(d, p); writes.push([p, structuredClone(d)]); },
        delete: (p) => { writes.push([p, null]); },
      };
      const result = await fn(tx);
      for (const [p, d] of writes) { if (d === null) this.docs.delete(p); else this.docs.set(p, d); }
      return result;
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next as Promise<T>;
  }

  async get(path: string) { const d = this.docs.get(path); return d ? structuredClone(d) : null; }

  async list(collectionPath: string, q: ListQuery) {
    const prefix = collectionPath + "/";
    let rows = [...this.docs.entries()]
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
      .map(([k, data]) => ({ id: k.slice(prefix.length), data: structuredClone(data) }));
    if (q.whereEq) rows = rows.filter((r) => r.data[q.whereEq![0]] === q.whereEq![1]);
    const dir = q.direction === "desc" ? -1 : 1;
    const cmp = (a: unknown, b: unknown) => (a! < b! ? -1 : a! > b! ? 1 : 0);
    rows.sort((a, b) => dir * (cmp(a.data[q.orderBy], b.data[q.orderBy]) || cmp(a.id, b.id)));
    if (q.after) {
      const [v, id] = q.after;
      rows = rows.filter((r) => dir * (cmp(r.data[q.orderBy], v) || cmp(r.id, id)) > 0);
    }
    return rows.slice(0, q.limit);
  }
}

export class MemoryBlobs implements BlobStore {
  readonly objects = new Map<string, Uint8Array>();
  failGets = 0;
  onGet: (() => Promise<void>) | null = null;
  async put(key: string, bytes: Uint8Array) { this.objects.set(key, bytes); }
  async delete(key: string) { this.objects.delete(key); }
  async get(key: string) {
    if (this.failGets > 0) { this.failGets--; throw new Error("transient storage error"); }
    if (this.onGet) { const f = this.onGet; this.onGet = null; await f(); }
    return this.objects.get(key) ?? null;
  }
}

export const SCOPE = { orgId: "o1", projectId: "p1" };
export const base = "orgs/o1/projects/p1";

export function makeWorld() {
  const store = new MemoryStore();
  const blobs = new MemoryBlobs();
  let t = Date.parse("2026-11-12T00:00:00Z");
  const now = () => new Date((t += 1));
  const member = (orgId: string, projectId: string, uid: string, role: string, active = true) =>
    store.docs.set(`orgs/${orgId}/projects/${projectId}/members/${uid}`, { schemaVersion: 1, orgId, projectId, uid, role, active });
  member("o1", "p1", "contribA", "contributor");
  member("o1", "p1", "contribB", "contributor");
  member("o1", "p1", "analyst", "analyst");
  member("o1", "p1", "rev", "reviewer");
  member("o1", "p1", "rev2nd", "reviewer");
  member("o1", "p1", "admin", "admin");
  for (const n of [1, 2, 3, 4]) member("o1", "p1", `obs${n}`, "contributor");
  member("o1", "p1", "revoked", "contributor", false);
  member("o1", "p2", "rev2", "reviewer");
  member("o1", "p2", "contribA", "contributor"); // same user, different project
  const deps: Deps = {
    verifyToken: async (tok) => { if (tok === "bad") throw new Error("bad"); return { uid: tok }; },
    repo: {
      getProjectMembership: (s, uid) => store.get(`orgs/${s.orgId}/projects/${s.projectId}/members/${uid}`),
      listAuditEvents: async (s, after, limit) =>
        (await store.list(`orgs/${s.orgId}/projects/${s.projectId}/audit_events`, { orderBy: "sequence", after: [after, ""], limit })).map((r) => r.data),
    },
    identity: { findUidByEmail: async (email) => ({ "newbie@demo.test": "newbie", "obs1@demo.test": "obs1", "rev@demo.test": "rev", "analyst@demo.test": "analyst", "admin@demo.test": "admin", "rev2nd@demo.test": "rev2nd" } as Record<string, string>)[email] ?? null },
    providerMode: "mock", synthetic: true,
    evidence: { store, blobs, now, provider: new MockProvider(), synthetic: true },
  };
  return { store, blobs, deps, now, member };
}

/** A provider that behaves like the mock except for the given overrides (for failure and abuse tests). */
export function providerWith(over: Partial<AiProvider>): AiProvider {
  const base = new MockProvider();
  return Object.assign(Object.create(base) as AiProvider, over);
}
