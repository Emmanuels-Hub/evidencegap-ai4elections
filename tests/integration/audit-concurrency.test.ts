import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { verifyChain, type AuditEventInput } from "@evidencegap/domain";
import { appendAuditEvent, enqueueOutboxJob, auditEventPath } from "../../apps/functions/src/services/transactional";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";

const app = initializeApp({ projectId: "demo-evidencegap" }, "audit-test");
const db = getFirestore(app);
const store = new FirestoreStore(db);
afterAll(async () => { await deleteApp(app); });

describe("audit + outbox on the Firestore emulator", () => {
  const scope = { orgId: "o-audit", projectId: "p-audit" };

  it("concurrent transactions get unique consecutive sequences and a valid chain", async () => {
    const N = 8;
    await Promise.all(
      Array.from({ length: N }, (_, i) =>
        store.runTx((tx) => appendAuditEvent(tx, scope, { actorId: "u" + i, action: "test", entityId: "e" + i }, new Date().toISOString())),
      ),
    );
    const events: Array<AuditEventInput & { prevHash: string; eventHash: string }> = [];
    for (let n = 1; n <= N; n++) {
      const snap = await db.doc(auditEventPath(scope, n)).get();
      expect(snap.exists).toBe(true);
      events.push(snap.data() as never);
    }
    expect(verifyChain(events)).toEqual({ ok: true });
    expect((await db.doc(auditEventPath(scope, N + 1)).get()).exists).toBe(false);
  });

  it("concurrent identical outbox enqueues create exactly one job", async () => {
    const req = { dedupeKey: "job-1", type: "extract", resourceIds: { revisionId: "r1" } };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => store.runTx((tx) => enqueueOutboxJob(tx, scope, req, new Date().toISOString()))),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    const jobs = await db.collection(`orgs/${scope.orgId}/projects/${scope.projectId}/outbox_jobs`).get();
    expect(jobs.size).toBe(1);
  });
});
