import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";
import { submitEvidence } from "../../apps/functions/src/services/evidence";
import { processJob } from "../../apps/functions/src/services/jobs";
import { commitPlan } from "../../apps/functions/src/services/plans";
import { listClaims, reviewClaim } from "../../apps/functions/src/services/claims";
import { createConclusion, getAssessment, listAssessments, requestAssessment, reviewAssessment } from "../../apps/functions/src/services/conclusions";
import { setEligibility } from "../../apps/functions/src/services/eligibility";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { MemoryBlobs } from "../helpers/memory";

const app = initializeApp({ projectId: "demo-evidencegap" }, "m4-test");
const db = getFirestore(app);
const store = new FirestoreStore(db);
afterAll(async () => { await deleteApp(app); });
const deps = { store, blobs: new MemoryBlobs(), now: () => new Date(), provider: new MockProvider() };
const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as {
  expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }>;
  evidence: Array<{ text: string }>;
};
const rows = scenario.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }));
const meta = { pseudonym: "obs", originKind: "observer_report" as const };
const scopeDefaults = { referenceDate: "2026-12-01", utcOffset: "+01:00" };

async function drain(s: { orgId: string; projectId: string }) {
  for (let i = 0; i < 200; i++) {
    const snap = await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/outbox_jobs`).where("status", "==", "queued").get();
    if (snap.empty) return;
    for (const d of snap.docs) await processJob(deps, s, d.id);
  }
  throw new Error("jobs did not settle");
}

describe("M4 on the Firestore emulator", () => {
  it("28 confirmed reports: 'All 40' is insufficient, the listed subset is supported, freshness follows withdrawals, and one review decision wins a race", async () => {
    const s = { orgId: "o-m4", projectId: "p-flow" };
    expect((await commitPlan(deps, s, "admin", { slots: rows }, "demo", "m4-plan-key-1")).ok).toBe(true);
    const evidenceIds: string[] = [];
    for (const [i, e] of scenario.evidence.entries()) {
      const r = await submitEvidence(deps, s, { actorId: "obs" + (i % 4), idempotencyKey: `m4-sub-key-${i}`, declaredType: "text/plain", bytes: new TextEncoder().encode(e.text), meta, route: "POST evidence" });
      if (!r.ok) throw new Error("submit");
      evidenceIds.push(r.body.evidenceId);
    }
    await drain(s);
    for (const c of (await listClaims(store, s)).items) await reviewClaim(deps, s, "rev", c.id, { decision: "confirmed", expectedVersion: c.version });

    const all = await createConclusion(deps, s, "analyst", { title: "All", draftText: "All 40 polling units opened at 08:30.", scope: scopeDefaults }, "m4-con-key-0001");
    const subset = await createConclusion(deps, s, "analyst", { title: "Subset", draftText: "Reports for PU-001 to PU-028 state opening at 08:30.", scope: scopeDefaults }, "m4-con-key-0002");
    if (!all.ok || !subset.ok) throw new Error("conclusion");
    const r1 = await requestAssessment(deps, s, "analyst", all.body.id, 1, "m4-assess-key-01");
    const r2 = await requestAssessment(deps, s, "analyst", subset.body.id, 1, "m4-assess-key-02");
    if (!r1.ok || !r2.ok) throw new Error("assess");
    await drain(s);

    const a1 = await getAssessment(store, s, r1.body.assessmentId);
    const a2 = await getAssessment(store, s, r2.body.assessmentId);
    expect(a1?.runStatus).toBe("succeeded");
    expect(a1?.claims[0]).toMatchObject({ label: "insufficient", facts: { universe: 40, supported: 28, missing: 12 } });
    expect(a2?.claims[0]).toMatchObject({ label: "supported", facts: { universe: 28, supported: 28 } });
    expect(a2?.claims[0]?.citations.length).toBeGreaterThan(0);
    expect(a2?.freshness).toBe("fresh");
    expect((await listAssessments(store, s, subset.body.id)).map((x) => x.id)).toEqual([r2.body.assessmentId]);

    // Concurrent reviewers on the same version: exactly one decision is recorded.
    const results = await Promise.all(["r1", "r2", "r3"].map((r) => reviewAssessment(deps, s, r, r2.body.assessmentId, { action: "accept", expectedVersion: 1 })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.status === 409)).toBe(true);
    const reviewed = await getAssessment(store, s, r2.body.assessmentId);
    expect(reviewed).toMatchObject({ reviewState: "accepted", reviewVersion: 2 });
    expect(reviewed?.decisions).toHaveLength(1);

    // Withdrawing a cited source invalidates the assessment but keeps its recorded output and decision.
    const revId = a2!.claims[0]!.citations[0]!.revisionId;
    const evId = revId.replace(/_r\d+$/, "");
    const ev = await store.get(`orgs/${s.orgId}/projects/${s.projectId}/evidence/${evId}`);
    expect((await setEligibility(deps, s, "rev", evId, { eligibility: "withdrawn", reason: "Observer withdrew it", expectedVersion: Number(ev!["version"]) })).ok).toBe(true);
    const invalid = await getAssessment(store, s, r2.body.assessmentId);
    expect(invalid).toMatchObject({ freshness: "invalidated", reviewState: "accepted" });
    expect(invalid?.claims[0]?.label).toBe("supported");
    expect(evidenceIds).toContain(evId);
    // and a re-review of the invalidated assessment (other than reject) is refused
    expect((await reviewAssessment(deps, s, "r1", r2.body.assessmentId, { action: "accept", expectedVersion: 2 })).ok).toBe(false);
  });

  it("concurrent assess requests with one Idempotency-Key create one assessment and one job", async () => {
    const s = { orgId: "o-m4", projectId: "p-idem" };
    await commitPlan(deps, s, "admin", { slots: rows }, "demo", "m4-plan-key-2");
    const c = await createConclusion(deps, s, "analyst", { title: "T", draftText: "PU-001 opened at 08:30.", scope: scopeDefaults }, "m4-con-key-0003");
    if (!c.ok) throw new Error("conclusion");
    const results = await Promise.all(Array.from({ length: 4 }, () => requestAssessment(deps, s, "analyst", c.body.id, 1, "m4-assess-same-1")));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(new Set(results.map((r) => (r.ok ? r.body.assessmentId : ""))).size).toBe(1);
    expect((await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/assessments`).get()).size).toBe(1);
  });
});
