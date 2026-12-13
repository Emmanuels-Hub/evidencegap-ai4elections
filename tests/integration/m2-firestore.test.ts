import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";
import { submitEvidence } from "../../apps/functions/src/services/evidence";
import { processJob } from "../../apps/functions/src/services/jobs";
import { commitPlan, excludeSlots, loadPlan } from "../../apps/functions/src/services/plans";
import { listClaims, reviewClaim } from "../../apps/functions/src/services/claims";
import { getCoverage } from "../../apps/functions/src/services/coverageQuery";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { MemoryBlobs } from "../helpers/memory";

const app = initializeApp({ projectId: "demo-evidencegap" }, "m2-test");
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

async function drain(scope: { orgId: string; projectId: string }) {
  for (let i = 0; i < 100; i++) {
    const snap = await db.collection(`orgs/${scope.orgId}/projects/${scope.projectId}/outbox_jobs`).where("status", "==", "queued").get();
    if (snap.empty) return;
    for (const d of snap.docs) await processJob(deps, scope, d.id);
  }
  throw new Error("jobs did not settle");
}

describe("M2 on the Firestore emulator", () => {
  it("commits a maximum-size plan (400 slots) in one transaction and reads it back", async () => {
    const s = { orgId: "o-m2", projectId: "p-big" };
    const big = Array.from({ length: 400 }, (_, i) => ({ locationCode: `L${i}`, eventType: "opening", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" }));
    const r = await commitPlan(deps, s, "admin", { slots: big }, "max plan", "big-plan-key-1");
    expect(r.ok).toBe(true);
    const loaded = await loadPlan(store, s);
    expect(loaded?.slots).toHaveLength(400);
    expect(loaded?.version).toBe(1);
  });

  it("concurrent commits with the same key produce one plan version; different keys serialise to versions 1 and 2", async () => {
    const s = { orgId: "o-m2", projectId: "p-conc" };
    const same = await Promise.all(Array.from({ length: 3 }, () => commitPlan(deps, s, "admin", { slots: rows }, "same", "same-plan-key-1")));
    expect(same.every((x) => x.ok)).toBe(true);
    expect(new Set(same.map((x) => (x.ok ? x.body.planVersionId : ""))).size).toBe(1);
    const snap = await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/plan_versions`).get();
    expect(snap.size).toBe(1);
    const two = await Promise.all([
      commitPlan(deps, s, "admin", { slots: rows.slice(0, 5) }, "a", "plan-key-aaaa-1"),
      commitPlan(deps, s, "admin", { slots: rows.slice(0, 6) }, "b", "plan-key-bbbb-1"),
    ]);
    expect(two.map((x) => (x.ok ? x.body.version : 0)).sort()).toEqual([2, 3]);
  });

  it("full flow: plan, 28 reports, extraction, claim proposal, confirmation, coverage 28/40, then exclusion", async () => {
    const s = { orgId: "o-m2", projectId: "p-flow" };
    expect((await commitPlan(deps, s, "admin", { slots: rows }, "demo", "flow-plan-key-1")).ok).toBe(true);
    for (const [i, e] of scenario.evidence.entries()) {
      const r = await submitEvidence(deps, s, { actorId: "obs" + (i % 4), idempotencyKey: `flow-sub-key-${i}`, declaredType: "text/plain", bytes: new TextEncoder().encode(e.text), meta, route: "POST evidence" });
      expect(r.ok).toBe(true);
    }
    await drain(s);
    const { items } = await listClaims(store, s);
    expect(items).toHaveLength(28);
    expect((await getCoverage(store, s)).received).toBe(0);
    for (const c of items) expect((await reviewClaim(deps, s, "rev", c.id, { decision: "confirmed", expectedVersion: c.version })).ok).toBe(true);
    const cov = await getCoverage(store, s);
    expect({ received: cov.received, applicable: cov.applicable, percent: cov.percent, missing: cov.missing.length }).toEqual({ received: 28, applicable: 40, percent: 70, missing: 12 });
    const target = cov.missing[0]!;
    const ex = await excludeSlots(deps, s, "admin", [target.key], "Polling unit flooded", "flow-excl-key-1");
    expect(ex.ok).toBe(true);
    expect(await getCoverage(store, s)).toMatchObject({ received: 28, applicable: 39, percent: 71.8, planVersion: 2 });
  });

  it("two reviewers racing on one claim: exactly one wins, the other gets a conflict", async () => {
    const s = { orgId: "o-m2", projectId: "p-race" };
    await commitPlan(deps, s, "admin", { slots: rows }, "demo", "race-plan-key-1");
    await submitEvidence(deps, s, { actorId: "obs0", idempotencyKey: "race-sub-key-1", declaredType: "text/plain", bytes: new TextEncoder().encode(scenario.evidence[0]!.text), meta, route: "POST evidence" });
    await drain(s);
    const [c] = (await listClaims(store, s)).items;
    const results = await Promise.all(["r1", "r2", "r3"].map((r) => reviewClaim(deps, s, r, c!.id, { decision: "confirmed", expectedVersion: 1 })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.status === 409)).toBe(true);
    expect((await listClaims(store, s)).items[0]).toMatchObject({ state: "accepted", version: 2 });
  });
});
