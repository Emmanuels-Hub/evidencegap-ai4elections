import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";
import { submitEvidence } from "../../apps/functions/src/services/evidence";
import { processJob } from "../../apps/functions/src/services/jobs";
import { commitPlan } from "../../apps/functions/src/services/plans";
import { listClaims, reviewClaim } from "../../apps/functions/src/services/claims";
import { createConclusion, getAssessment, requestAssessment, reviewAssessment } from "../../apps/functions/src/services/conclusions";
import { downloadExport, getExport, listExports, requestExport } from "../../apps/functions/src/services/exports";
import { setEligibility } from "../../apps/functions/src/services/eligibility";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { MemoryBlobs } from "../helpers/memory";

const app = initializeApp({ projectId: "demo-evidencegap" }, "m5-test");
const db = getFirestore(app);
const store = new FirestoreStore(db);
afterAll(async () => { await deleteApp(app); });
const deps = { store, blobs: new MemoryBlobs(), now: () => new Date(), provider: new MockProvider(), synthetic: true };
const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as {
  expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }>;
  evidence: Array<{ text: string }>;
};
const rows = scenario.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }));
const meta = { pseudonym: "obs", originKind: "observer_report" as const };

async function drain(s: { orgId: string; projectId: string }) {
  for (let i = 0; i < 200; i++) {
    const snap = await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/outbox_jobs`).where("status", "==", "queued").get();
    if (snap.empty) return;
    for (const d of snap.docs) await processJob(deps, s, d.id);
  }
  throw new Error("jobs did not settle");
}

describe("M5 exports on the Firestore emulator", () => {
  it("accept → export → download, then withdrawing a cited source invalidates it; concurrent requests with one key make one export", async () => {
    const s = { orgId: "o-m5", projectId: "p-flow" };
    await commitPlan(deps, s, "admin", { slots: rows }, "demo", "m5-plan-key-1");
    for (const [i, e] of scenario.evidence.entries()) {
      const r = await submitEvidence(deps, s, { actorId: "obs" + (i % 4), idempotencyKey: `m5-sub-key-${i}`, declaredType: "text/plain", bytes: new TextEncoder().encode(e.text), meta, route: "POST evidence" });
      if (!r.ok) throw new Error("submit");
    }
    await drain(s);
    for (const c of (await listClaims(store, s)).items) await reviewClaim(deps, s, "rev", c.id, { decision: "confirmed", expectedVersion: c.version });
    const c = await createConclusion(deps, s, "analyst", { title: "Subset", draftText: "Reports for PU-001 to PU-028 state opening at 08:30.", scope: { referenceDate: "2026-12-01", utcOffset: "+01:00" } }, "m5-con-key-0001");
    if (!c.ok) throw new Error("conclusion");
    const ar = await requestAssessment(deps, s, "analyst", c.body.id, 1, "m5-assess-key-01");
    if (!ar.ok) throw new Error("assess");
    await drain(s);
    expect((await reviewAssessment(deps, s, "rev", ar.body.assessmentId, { action: "accept", expectedVersion: 1 })).ok).toBe(true);
    const a = (await getAssessment(store, s, ar.body.assessmentId))!;
    expect(a).toMatchObject({ reviewState: "accepted", freshness: "fresh" });

    // Concurrent identical requests: one export, one job.
    const reqs = await Promise.all(Array.from({ length: 4 }, () => requestExport(deps, s, "rev", { assessmentId: a.id, format: "json", expectedVersion: 2 }, "m5-export-same-1")));
    expect(reqs.every((r) => r.ok)).toBe(true);
    expect(new Set(reqs.map((r) => (r.ok ? r.body.exportId : ""))).size).toBe(1);
    expect((await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/exports`).get()).size).toBe(1);

    await drain(s);
    const xid = reqs[0]!.ok ? reqs[0]!.body.exportId : "";
    expect(await getExport(deps, s, xid)).toMatchObject({ status: "ready", downloadable: true });
    const dl = await downloadExport(deps, s, "rev", xid);
    expect(dl.ok).toBe(true);
    if (dl.ok) {
      const doc = JSON.parse(new TextDecoder().decode(dl.bytes)) as { snapshot: { id: string }; coverage: { received: number; applicable: number }; validation: { status: string } };
      expect(doc).toMatchObject({ snapshot: { id: a.snapshotId }, coverage: { received: 28, applicable: 40 }, validation: { status: "validated" } });
    }
    expect((await listExports(deps, s, a.id)).map((x) => x.id)).toEqual([xid]);

    // Withdraw a cited source: invalidated immediately, not downloadable, and a second concurrent reader does not double-audit.
    const evId = a.claims[0]!.citations[0]!.revisionId.replace(/_r\d+$/, "");
    const ev = await store.get(`orgs/${s.orgId}/projects/${s.projectId}/evidence/${evId}`);
    expect((await setEligibility(deps, s, "rev", evId, { eligibility: "withdrawn", reason: "Observer withdrew it", expectedVersion: Number(ev!["version"]) })).ok).toBe(true);
    const reads = await Promise.all([getExport(deps, s, xid), getExport(deps, s, xid), downloadExport(deps, s, "rev", xid)]);
    expect(reads[0]).toMatchObject({ status: "invalidated", downloadable: false });
    expect(reads[2].ok).toBe(false);
    const audit = await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/audit_events`).where("action", "==", "export.invalidated").get();
    expect(audit.size).toBe(1);
    expect((await requestExport(deps, s, "rev", { assessmentId: a.id, format: "markdown", expectedVersion: 2 }, "m5-export-new-key1")).ok).toBe(false);
  });
});
