import { afterAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
import { FirestoreStore } from "../../apps/functions/src/services/firestoreTx";
import { submitEvidence } from "../../apps/functions/src/services/evidence";
import { processJob } from "../../apps/functions/src/services/jobs";
import { commitPlan } from "../../apps/functions/src/services/plans";
import { listClaims, reviewClaim } from "../../apps/functions/src/services/claims";
import { createConclusion, getAssessment, requestAssessment, reviewAssessment } from "../../apps/functions/src/services/conclusions";
import { getExport, requestExport } from "../../apps/functions/src/services/exports";
import { addMember, changeRole, revokeMember } from "../../apps/functions/src/services/members";
import { confirmationPhrase, exportDeletionLedger, replayDeletionLedger, requestDeletion } from "../../apps/functions/src/services/deletion";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { MemoryBlobs } from "../helpers/memory";

const app = initializeApp({ projectId: "demo-evidencegap" }, "m7-test");
const db: Firestore = getFirestore(app);
const store = new FirestoreStore(db);
afterAll(async () => { await deleteApp(app); });
const blobs = new MemoryBlobs();
const deps = { store, blobs, now: () => new Date(), provider: new MockProvider(), synthetic: true };

const TOKEN = "ZEBRA7731";
const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as {
  expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }>;
  evidence: Array<{ text: string }>;
};
const rows = scenario.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }));
const meta = { pseudonym: "secret-observer-name", originKind: "observer_report" as const };

async function drain(s: { orgId: string; projectId: string }) {
  for (let i = 0; i < 200; i++) {
    const snap = await db.collection(`orgs/${s.orgId}/projects/${s.projectId}/outbox_jobs`).where("status", "==", "queued").get();
    if (snap.empty) return;
    for (const d of snap.docs) await processJob(deps, s, d.id);
  }
  throw new Error("jobs did not settle");
}

/** Every document under the project, whatever the collection. */
async function dump(s: { orgId: string; projectId: string }): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>();
  const cols = await db.doc(`orgs/${s.orgId}/projects/${s.projectId}`).listCollections();
  for (const c of cols) for (const d of (await c.get()).docs) out.set(d.ref.path, d.data());
  return out;
}
const everything = async (s: { orgId: string; projectId: string }) => JSON.stringify([...(await dump(s)).entries()]) + [...blobs.objects.values()].map((b) => new TextDecoder().decode(b)).join("\n");

describe("deletion and restore drill on the Firestore emulator", () => {
  it("purges content and derived data with real transactions; a restored backup is re-deleted from the ledger", async () => {
    const s = { orgId: "o-m7", projectId: "p-del" };
    await commitPlan(deps, s, "admin", { slots: rows }, "demo", "m7-plan-key-1");
    const ids: string[] = [];
    for (const [i, e] of scenario.evidence.entries()) {
      const text = i === 0 ? e.text.replace(/\.$/, ` (ref ${TOKEN}).`) : e.text;
      const r = await submitEvidence(deps, s, { actorId: "obs" + (i % 4), idempotencyKey: `m7-sub-key-${i}`, declaredType: "text/plain", bytes: new TextEncoder().encode(text), meta, route: "POST evidence" });
      if (!r.ok) throw new Error("submit");
      ids.push(r.body.evidenceId);
    }
    await drain(s);
    for (const c of (await listClaims(store, s)).items) await reviewClaim(deps, s, "rev", c.id, { decision: "confirmed", expectedVersion: c.version });
    const con = await createConclusion(deps, s, "analyst", { title: "T", draftText: "PU-001 opened at 08:30.", scope: { referenceDate: "2026-12-01", utcOffset: "+01:00" } }, "m7-con-key-0001");
    if (!con.ok) throw new Error("conclusion");
    const ar = await requestAssessment(deps, s, "analyst", con.body.id, 1, "m7-assess-key-01");
    if (!ar.ok) throw new Error("assess");
    await drain(s);
    await reviewAssessment(deps, s, "rev", ar.body.assessmentId, { action: "accept", expectedVersion: 1 });
    const ex = await requestExport(deps, s, "rev", { assessmentId: ar.body.assessmentId, format: "markdown", expectedVersion: 2 }, "m7-export-key-01");
    if (!ex.ok) throw new Error("export");
    await drain(s);
    expect(await everything(s)).toContain(TOKEN);

    // The backup is taken while the evidence exists.
    const backupDocs = await dump(s);
    const backupBlobs = new Map([...blobs.objects.entries()].map(([k, v]) => [k, new Uint8Array(v)]));

    const victim = ids[0]!;
    const evDoc = await store.get(`orgs/${s.orgId}/projects/${s.projectId}/evidence/${victim}`);
    const req = await requestDeletion(deps, s, "admin", victim, { reason: "Observer asked for deletion", expectedVersion: Number(evDoc!["version"]), confirmation: confirmationPhrase(victim) });
    expect(req.ok).toBe(true);
    // A second concurrent request for the same evidence must not create a second deletion.
    const second = await Promise.all([1, 2, 3].map(() => requestDeletion(deps, s, "admin", victim, { reason: "again", expectedVersion: Number(evDoc!["version"]) + 1, confirmation: confirmationPhrase(victim) })));
    expect(second.every((r) => !r.ok)).toBe(true);
    await drain(s);

    expect(await everything(s), "deleted content must be gone from every document and blob").not.toContain(TOKEN);
    const tomb = await store.get(`orgs/${s.orgId}/projects/${s.projectId}/evidence/${victim}`);
    expect(tomb).toMatchObject({ eligibility: "deleted" });
    expect(Object.keys(tomb!).sort()).toEqual(["deletedAt", "deletionId", "eligibility", "orgId", "projectId", "schemaVersion", "status", "version"]);
    const a = await getAssessment(store, s, ar.body.assessmentId);
    expect(a?.freshness).toBe("invalidated");
    expect(a?.claims[0]?.citations.every((c) => c.quote === "[removed: source deleted]")).toBe(true);
    expect(await getExport(deps, s, ex.body.exportId)).toMatchObject({ status: "invalidated", downloadable: false });
    const ledger = JSON.parse(JSON.stringify(await exportDeletionLedger(store, s)));
    expect(ledger).toHaveLength(1);
    expect(ledger[0].counts).toMatchObject({ revisions: 1, claims: 1, assessmentsRedacted: 1, exportsPurged: 1 });
    // The other 27 reports are untouched.
    expect((await listClaims(store, s)).items.filter((c) => c.state === "accepted")).toHaveLength(27);

    // Disaster: wipe and restore the OLD backup. The deleted content comes back...
    for (const p of (await dump(s)).keys()) await db.doc(p).delete();
    for (const [p, d] of backupDocs) await db.doc(p).set(d);
    blobs.objects.clear(); for (const [k, v] of backupBlobs) blobs.objects.set(k, new Uint8Array(v));
    expect(await everything(s)).toContain(TOKEN);
    // ...until the ledger kept outside the backup is replayed.
    const r = await replayDeletionLedger(deps, s, ledger);
    expect(r).toEqual({ replayed: 1, alreadyGone: 0 });
    expect(await everything(s), "restored deleted content must be removed again").not.toContain(TOKEN);
    expect(await store.get(`orgs/${s.orgId}/projects/${s.projectId}/evidence/${victim}`)).toMatchObject({ eligibility: "deleted" });
    expect(await replayDeletionLedger(deps, s, ledger)).toEqual({ replayed: 0, alreadyGone: 1 });
    expect((await listClaims(store, s)).items.filter((c) => c.state === "accepted")).toHaveLength(27);
  });
});

describe("membership on the Firestore emulator", () => {
  it("two admins revoking each other at the same moment leave exactly one active admin", async () => {
    const s = { orgId: "o-m7", projectId: "p-members" };
    const seed = (uid: string) => db.doc(`orgs/${s.orgId}/projects/${s.projectId}/members/${uid}`).set({ schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, uid, role: "admin", active: true });
    await seed("adminA"); await seed("adminB");
    for (let round = 0; round < 5; round++) {
      const members = await store.list(`orgs/${s.orgId}/projects/${s.projectId}/members`, { orderBy: "uid", limit: 10 });
      const versions = Object.fromEntries(members.map((m) => [m.id, typeof m.data["version"] === "number" ? m.data["version"] : 1])) as Record<string, number>;
      const active = members.filter((m) => m.data["active"] === true).map((m) => m.id);
      if (active.length < 2) break;
      const [a, b] = active as [string, string];
      const results = await Promise.all([revokeMember(deps, s, a, b, versions[b]!), revokeMember(deps, s, b, a, versions[a]!)]);
      expect(results.filter((r) => r.ok).length, `round ${round}`).toBe(1);
      const after = await store.list(`orgs/${s.orgId}/projects/${s.projectId}/members`, { orderBy: "uid", limit: 10 });
      expect(after.filter((m) => m.data["active"] === true && m.data["role"] === "admin")).toHaveLength(1);
      // bring the revoked one back so the next round races again
      const gone = after.find((m) => m.data["active"] !== true)!;
      expect((await addMember(deps, s, "seed", { uid: gone.id, email: `${gone.id}@demo.test`, role: "admin" })).ok).toBe(true);
    }
  });

  it("role changes and revocation use compare-and-swap on the version", async () => {
    const s = { orgId: "o-m7", projectId: "p-members2" };
    await db.doc(`orgs/${s.orgId}/projects/${s.projectId}/members/admin1`).set({ schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, uid: "admin1", role: "admin", active: true });
    expect((await addMember(deps, s, "admin1", { uid: "u1", email: "u1@demo.test", role: "contributor" })).ok).toBe(true);
    const race = await Promise.all([changeRole(deps, s, "admin1", "u1", "analyst", 1), changeRole(deps, s, "admin1", "u1", "reviewer", 1), revokeMember(deps, s, "admin1", "u1", 1)]);
    expect(race.filter((r) => r.ok)).toHaveLength(1);
    expect(race.filter((r) => !r.ok).every((r) => !r.ok && r.status === 409)).toBe(true);
  });
});
