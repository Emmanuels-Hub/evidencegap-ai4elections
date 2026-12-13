import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";
import { submitEvidence } from "../../apps/functions/src/services/evidence";
import { processExtractionJob } from "../../apps/functions/src/services/jobs";
import { listEvidence, getEvidenceDetail } from "../../apps/functions/src/services/evidenceQueries";
import { MemoryBlobs } from "../helpers/memory";
import { MockProvider } from "../../apps/functions/src/providers/mock";

const app = initializeApp({ projectId: "demo-evidencegap" }, "store-test");
const store = new FirestoreStore(getFirestore(app));
afterAll(async () => { await deleteApp(app); });

const scope = { orgId: "o-store", projectId: "p-store" };
const meta = { pseudonym: "obs", originKind: "observer_report" as const };
const bytes = (s: string) => new TextEncoder().encode(s);

describe("evidence flow on the Firestore emulator", () => {
  const blobs = new MemoryBlobs();
  const deps = { store, blobs, now: () => new Date(), provider: new MockProvider() };

  it("concurrent identical submissions under different keys create one evidence and one job", async () => {
    const results = await Promise.all(Array.from({ length: 4 }, (_, i) =>
      submitEvidence(deps, scope, { actorId: "u1", idempotencyKey: `concurrent-key-${i}`, declaredType: "text/plain", bytes: bytes("same bytes 123"), meta, route: "POST evidence" })));
    expect(results.every((r) => r.ok)).toBe(true);
    const ids = new Set(results.map((r) => (r.ok ? r.body.evidenceId : "")));
    expect(ids.size).toBe(1);
    const ev = await store.list(`orgs/${scope.orgId}/projects/${scope.projectId}/evidence`, { orderBy: "receivedAt", limit: 10 });
    expect(ev).toHaveLength(1);
    const receipts = await store.list(`orgs/${scope.orgId}/projects/${scope.projectId}/upload_receipts`, { orderBy: "receivedAt", limit: 10 });
    expect(receipts).toHaveLength(4);
  });

  it("concurrent replays of one Idempotency-Key produce one effect", async () => {
    const s2 = { orgId: "o-store", projectId: "p-store2" };
    const results = await Promise.all(Array.from({ length: 4 }, () =>
      submitEvidence(deps, s2, { actorId: "u1", idempotencyKey: "same-key-12345", declaredType: "text/plain", bytes: bytes("replayed body 5"), meta, route: "POST evidence" })));
    expect(new Set(results.map((r) => (r.ok ? r.body.evidenceId : "x"))).size).toBe(1);
    expect(await store.list(`orgs/${s2.orgId}/projects/${s2.projectId}/upload_receipts`, { orderBy: "receivedAt", limit: 10 })).toHaveLength(1);
    expect(await store.list(`orgs/${s2.orgId}/projects/${s2.projectId}/audit_events`, { orderBy: "sequence", limit: 10 })).toHaveLength(1);
  });

  it("processes a job to ready and serves it through keyset pagination and detail", async () => {
    const s3 = { orgId: "o-store", projectId: "p-store3" };
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await submitEvidence(deps, s3, { actorId: "u" + (i % 2), idempotencyKey: `page-key-${i}-aaaa`, declaredType: "text/plain", bytes: bytes(`paged report ${i}`), meta, route: "POST evidence" });
      if (!r.ok) throw new Error("submit failed");
      ids.push(r.body.evidenceId);
      expect(await processExtractionJob(deps, s3, r.body.jobId!)).toBe("succeeded");
    }
    const p1 = await listEvidence(store, s3, "analyst", "analyst", { limit: 2 });
    if (p1 === "bad_cursor") throw new Error("cursor");
    expect(p1.items.map((i) => i.id)).toEqual(ids.slice(0, 2));
    const p2 = await listEvidence(store, s3, "analyst", "analyst", { limit: 2, cursor: p1.next_cursor! });
    if (p2 === "bad_cursor") throw new Error("cursor");
    expect(p2.items.map((i) => i.id)).toEqual(ids.slice(2));
    const own = await listEvidence(store, s3, "u0", "contributor", { limit: 10 });
    if (own === "bad_cursor") throw new Error("cursor");
    expect(own.items.every((i) => i.submittedBy === "u0")).toBe(true);
    expect((await getEvidenceDetail(store, s3, "analyst", "analyst", ids[0]!))?.currentRevision?.text).toBe("paged report 0");
  });
});
