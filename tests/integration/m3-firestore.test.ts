import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";
import { submitEvidence } from "../../apps/functions/src/services/evidence";
import { processJob } from "../../apps/functions/src/services/jobs";
import { commitPlan } from "../../apps/functions/src/services/plans";
import { listClaims, reviewClaim } from "../../apps/functions/src/services/claims";
import { listRelationships, requestAnalysis, reviewRelationship } from "../../apps/functions/src/services/relationships";
import { createTask, getTask, listTasks, updateTask } from "../../apps/functions/src/services/tasks";
import { setEligibility } from "../../apps/functions/src/services/eligibility";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { MemoryBlobs } from "../helpers/memory";

const app = initializeApp({ projectId: "demo-evidencegap" }, "m3-test");
const db = getFirestore(app);
const store = new FirestoreStore(db);
afterAll(async () => { await deleteApp(app); });
const deps = { store, blobs: new MemoryBlobs(), now: () => new Date(), provider: new MockProvider() };
const meta = { pseudonym: "obs", originKind: "observer_report" as const };
const enc = (s: string) => new TextEncoder().encode(s);
const report = (loc: string, hhmm: string) => `At fictional polling unit ${loc}, voting opened at ${hhmm} WAT on 1 December 2026.`;
const plan = [{ locationCode: "PU-001", eventType: "opening", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" }];

async function drain(scope: { orgId: string; projectId: string }) {
  for (let i = 0; i < 100; i++) {
    const snap = await db.collection(`orgs/${scope.orgId}/projects/${scope.projectId}/outbox_jobs`).where("status", "==", "queued").get();
    if (snap.empty) return;
    for (const d of snap.docs) await processJob(deps, scope, d.id);
  }
  throw new Error("jobs did not settle");
}
async function member(s: { orgId: string; projectId: string }, uid: string, role: string) {
  await db.doc(`orgs/${s.orgId}/projects/${s.projectId}/members/${uid}`).set({ schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, uid, role, active: true });
}

describe("M3 on the Firestore emulator", () => {
  it("contradiction suggestion from two confirmed reports, then review, stale on withdrawal, and one decision wins a race", async () => {
    const s = { orgId: "o-m3", projectId: "p-rel" };
    await commitPlan(deps, s, "admin", { slots: plan }, "p", "rel-plan-key-1");
    const ids: string[] = [];
    for (const [i, t] of ["08:30", "10:20"].entries()) {
      const r = await submitEvidence(deps, s, { actorId: "obs" + i, idempotencyKey: `rel-sub-key-${i}`, declaredType: "text/plain", bytes: enc(report("PU-001", t)), meta, route: "POST evidence" });
      if (!r.ok) throw new Error("submit");
      ids.push(r.body.evidenceId);
    }
    await drain(s);
    for (const c of (await listClaims(store, s)).items) expect((await reviewClaim(deps, s, "rev", c.id, { decision: "confirmed", expectedVersion: c.version })).ok).toBe(true);
    const req = await requestAnalysis(deps, s, "analyst", "rel-analyse-key-1");
    expect(req.ok).toBe(true);
    await drain(s);
    const { items } = await listRelationships(store, s);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "possible_contradiction", state: "proposed", stale: false, independence: "not_established" });

    // Re-running analysis neither duplicates nor overwrites.
    await requestAnalysis(deps, s, "analyst", "rel-analyse-key-2");
    await drain(s);
    expect((await listRelationships(store, s)).items).toHaveLength(1);

    const results = await Promise.all(["r1", "r2", "r3"].map((r) => reviewRelationship(deps, s, r, items[0]!.id, { decision: "accepted", expectedVersion: 1 })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.status === 409)).toBe(true);

    const ev = await store.get(`orgs/${s.orgId}/projects/${s.projectId}/evidence/${ids[1]}`);
    expect((await setEligibility(deps, s, "rev", ids[1]!, { eligibility: "withdrawn", reason: "Observer withdrew it", expectedVersion: Number(ev!["version"]) })).ok).toBe(true);
    expect((await listRelationships(store, s)).items[0]).toMatchObject({ state: "accepted", stale: true });
  });

  it("tasks: contributor query is scoped to their own, and concurrent updates on one version produce exactly one winner", async () => {
    const s = { orgId: "o-m3", projectId: "p-task" };
    for (const [u, r] of [["analyst", "analyst"], ["rev", "reviewer"], ["obs1", "contributor"], ["obs2", "contributor"]] as const) await member(s, u, r);
    const t1 = await createTask(deps, s, "analyst", "analyst", { title: "Verify A", assigneeId: "obs1" }, "task-key-0001");
    const t2 = await createTask(deps, s, "analyst", "analyst", { title: "Verify B", assigneeId: "obs2" }, "task-key-0002");
    await createTask(deps, s, "analyst", "analyst", { title: "Unassigned" }, "task-key-0003");
    if (!t1.ok || !t2.ok) throw new Error("create");
    expect((await listTasks(store, s, "obs1", "contributor")).items.map((t) => t.title)).toEqual(["Verify A"]);
    expect((await listTasks(store, s, "analyst", "analyst")).items).toHaveLength(3);
    expect(await getTask(store, s, "obs1", "contributor", t2.body.id)).toBeNull();

    const race = await Promise.all([
      updateTask(deps, s, "analyst", "analyst", t1.body.id, { expectedVersion: 1, status: "in_progress" }),
      updateTask(deps, s, "rev", "reviewer", t1.body.id, { expectedVersion: 1, status: "cancelled", reason: "Not needed" }),
      updateTask(deps, s, "obs1", "contributor", t1.body.id, { expectedVersion: 1, status: "in_progress" }),
    ]);
    expect(race.filter((r) => r.ok)).toHaveLength(1);
    expect(race.filter((r) => !r.ok).every((r) => !r.ok && r.status === 409)).toBe(true);

    const same = await Promise.all(Array.from({ length: 3 }, () => createTask(deps, s, "analyst", "analyst", { title: "Idempotent" }, "task-key-same1")));
    expect(new Set(same.map((r) => (r.ok ? r.body.id : "x"))).size).toBe(1);
    expect((await listTasks(store, s, "analyst", "analyst")).items.filter((t) => t.title === "Idempotent")).toHaveLength(1);
  });
});
