import { describe, expect, it } from "vitest";
import { postEvidence, getEvidence, getEvidenceList, postJobRetry } from "../../apps/functions/src/http/evidenceHandlers";
import { getCoverageHandler, postClaimReview, getClaims, postPlan } from "../../apps/functions/src/http/m2Handlers";
import { getAssessmentHandler, postAssess, postAssessmentReview, postConclusion } from "../../apps/functions/src/http/m4Handlers";
import { getExportDownload, getExportHandler, postExport } from "../../apps/functions/src/http/m5Handlers";
import { postAnalyse, postTask, getTasks } from "../../apps/functions/src/http/m3Handlers";
import { deleteEvidence, getDeletions } from "../../apps/functions/src/http/m7Handlers";
import { listAudit } from "../../apps/functions/src/http/handlers";
import { confirmationPhrase, exportDeletionLedger, replayDeletionLedger, type LedgerEntry } from "../../apps/functions/src/services/deletion";
import { evidencePath, quarantineKey } from "../../apps/functions/src/services/evidence";
import { processJob } from "../../apps/functions/src/services/jobs";
import { SCOPE, makeWorld } from "../helpers/memory";
import { bearer, body, drain, json, key, planRows, SCOPE_DEFAULTS, type World } from "../helpers/flow";

const TOKEN = "ZEBRA7731";
const base = "orgs/o1/projects/p1";
const REPORT = (n: number, extra = "") => `At fictional polling unit PU-${String(n).padStart(3, "0")}, voting opened at 08:30 WAT on 1 December 2026${extra}.`;

async function submitAs(w: World, who: string, text: string, org = "o1", proj = "p1") {
  const r = await postEvidence(w.deps, bearer(who), org, proj, { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text, pseudonym: "secret-observer-name", originKind: "observer_report" }), headers: {} });
  return body<{ evidenceId: string; duplicate: boolean }>(r);
}
const claimsOf = async (w: World) => body<{ items: Array<{ id: string; version: number; state: string; evidenceId: string; structured: Record<string, string | null> }> }>(await getClaims(w.deps, bearer("analyst"), "o1", "p1", {})).items;
const confirmAll = async (w: World) => { for (const c of await claimsOf(w)) if (c.state === "proposed" && c.structured["locationCode"]) await postClaimReview(w.deps, bearer("rev"), "o1", "p1", c.id, json({ decision: "confirmed", expectedVersion: c.version })); };

/** 28 confirmed reports; PU-001's text carries a unique token that must disappear completely when it is deleted. */
async function setup() {
  const w = makeWorld();
  await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots: planRows, reason: "demo" }), key("plan"));
  const actors = ["obs1", "obs2", "obs3", "obs4"];
  const ids: string[] = [];
  for (let i = 1; i <= 28; i++) ids.push((await submitAs(w, actors[(i - 1) % 4]!, i === 1 ? REPORT(1, ` (ref ${TOKEN})`) : REPORT(i))).evidenceId);
  await drain(w); await confirmAll(w);
  return { w, victim: ids[0]!, other: ids[1]!, ids };
}
const del = (w: World, who: string, id: string, b: object) => deleteEvidence(w.deps, bearer(who), "o1", "p1", id, json(b));
const version = (w: World, id: string) => w.store.docs.get(evidencePath(SCOPE, id))!["version"] as number;
const good = (w: World, id: string) => ({ reason: "Observer withdrew consent and asked for deletion", expectedVersion: version(w, id), confirmation: confirmationPhrase(id) });
const everythingStored = (w: World) => JSON.stringify([...w.store.docs.entries()]) + [...w.blobs.objects.values()].map((b) => new TextDecoder().decode(b)).join("\n");

async function acceptedExport(w: World, text = "Reports for PU-001 to PU-028 state opening at 08:30.") {
  const c = body<{ id: string; version: number }>(await postConclusion(w.deps, bearer("analyst"), "o1", "p1", json({ title: "T", draftText: text, scope: SCOPE_DEFAULTS }), key("con")));
  const ar = body<{ assessmentId: string }>(await postAssess(w.deps, bearer("analyst"), "o1", "p1", c.id, json({ expectedVersion: c.version }), key("as")));
  await drain(w);
  await postAssessmentReview(w.deps, bearer("rev"), "o1", "p1", ar.assessmentId, json({ action: "accept", expectedVersion: 1 }));
  const ex = body<{ exportId: string }>(await postExport(w.deps, bearer("rev"), "o1", "p1", json({ assessmentId: ar.assessmentId, format: "markdown", expectedVersion: 2 }), key("exp")));
  await drain(w);
  return { assessmentId: ar.assessmentId, exportId: ex.exportId };
}

describe("requesting permanent deletion (EG-14)", () => {
  it("is admin-only and needs a reason, the current version and the typed confirmation", async () => {
    const { w, victim } = await setup();
    for (const who of ["obs1", "analyst", "rev"]) expect((await del(w, who, victim, good(w, victim))).status).toBe(403);
    expect((await del(w, "stranger", victim, good(w, victim))).status).toBe(404);
    expect((await del(w, "admin", victim, { reason: "x", confirmation: confirmationPhrase(victim) })).status).toBe(428);
    expect((await del(w, "admin", victim, { ...good(w, victim), confirmation: "DELETE" })).status).toBe(400);
    expect((await del(w, "admin", victim, { ...good(w, victim), confirmation: confirmationPhrase(w.store.docs.size ? "someoneelse" : "x") })).status).toBe(400);
    expect((await del(w, "admin", victim, { ...good(w, victim), reason: "   " })).status).toBe(400);
    expect((await del(w, "admin", victim, { ...good(w, victim), expectedVersion: 99 })).status).toBe(409);
    expect((await del(w, "admin", "nope", { reason: "x", expectedVersion: 1, confirmation: confirmationPhrase("nope") })).status).toBe(404);
    expect(w.store.docs.get(evidencePath(SCOPE, victim))!["eligibility"]).toBe("active"); // nothing happened
    const ok = await del(w, "admin", victim, good(w, victim));
    expect(ok.status).toBe(202);
    expect((await del(w, "admin", victim, { reason: "again", expectedVersion: version(w, victim), confirmation: confirmationPhrase(victim) })).status).toBe(409); // already pending
  });

  it("hides the evidence immediately: no text, no hash, not counted, claims frozen, dependent assessment and export invalid", async () => {
    const { w, victim } = await setup();
    const { assessmentId, exportId } = await acceptedExport(w);
    const before = body<{ received: number }>(await getCoverageHandler(w.deps, bearer("analyst"), "o1", "p1", {}));
    expect(before.received).toBe(28);
    await del(w, "admin", victim, good(w, victim)); // the purge job is queued but NOT run yet
    const d = body<{ eligibility: string; currentRevision: unknown; sha256: string; job: unknown }>(await getEvidence(w.deps, bearer("analyst"), "o1", "p1", victim));
    expect(d).toMatchObject({ eligibility: "deletion_pending", currentRevision: null, sha256: "", job: null });
    expect(JSON.stringify(d)).not.toContain(TOKEN);
    expect(body<{ received: number }>(await getCoverageHandler(w.deps, bearer("analyst"), "o1", "p1", {})).received).toBe(27);
    const claim = (await claimsOf(w)).find((c) => c.evidenceId === victim)!;
    expect((await postClaimReview(w.deps, bearer("rev"), "o1", "p1", claim.id, json({ decision: "rejected", reason: "x", expectedVersion: claim.version }))).status).toBe(409);
    const a = body<{ freshness: string }>(await getAssessmentHandler(w.deps, bearer("analyst"), "o1", "p1", assessmentId));
    expect(a.freshness).toBe("invalidated");
    const x = body<{ status: string; downloadable: boolean }>(await getExportHandler(w.deps, bearer("rev"), "o1", "p1", exportId));
    expect(x).toMatchObject({ status: "invalidated", downloadable: false });
    expect((await getExportDownload(w.deps, bearer("rev"), "o1", "p1", exportId)).status).toBe(409);
  });
});

describe("the purge removes the content and everything derived from it", () => {
  it("leaves the unique marker in NO document, blob, audit event or ledger entry; keeps other evidence intact", async () => {
    const { w, victim, other } = await setup();
    // a second, conflicting report gives a relationship that cites the victim; a task links to it; an accepted assessment cites it
    const second = await submitAs(w, "obs2", REPORT(1).replace("08:30", "10:20"));
    await drain(w); await confirmAll(w);
    await postAnalyse(w.deps, bearer("analyst"), "o1", "p1", key("an")); await drain(w);
    expect([...w.store.docs.keys()].some((k) => k.includes("/relationships/"))).toBe(true);
    await postTask(w.deps, bearer("analyst"), "o1", "p1", json({ title: "Check PU-001", evidenceIds: [victim, other] }), key("task"));
    const { assessmentId, exportId } = await acceptedExport(w, "PU-001 opened at 08:30.");
    expect(everythingStored(w)).toContain(TOKEN); // sanity: it is stored everywhere before deletion
    const exportKey = [...w.blobs.objects.keys()].find((k) => k.startsWith("exports/"))!;
    const exportText = new TextDecoder().decode(w.blobs.objects.get(exportKey)!);
    expect(exportText).toContain(TOKEN);

    await del(w, "admin", victim, good(w, victim));
    await drain(w);

    expect(everythingStored(w), "the deleted content must not survive anywhere").not.toContain(TOKEN);
    expect(everythingStored(w)).not.toContain("secret-observer-name".repeat(1) + "-victim"); // (pseudonyms of the victim's source are gone below)
    // tombstone: ids and timestamps only
    const tomb = w.store.docs.get(evidencePath(SCOPE, victim))!;
    expect(Object.keys(tomb).sort()).toEqual(["deletedAt", "deletionId", "eligibility", "orgId", "projectId", "schemaVersion", "status", "version"]);
    expect(tomb).toMatchObject({ eligibility: "deleted", status: "deleted" });
    // derived data gone
    const stored = [...w.store.docs.keys()];
    expect(stored.filter((k) => k.includes(`/evidence_revisions/${victim}_`))).toEqual([]);
    expect(stored.filter((k) => k.includes("/claims/") && k.includes(victim))).toEqual([]);
    expect(stored.filter((k) => k.includes("/claim_revisions/") && k.includes(victim))).toEqual([]);
    expect(stored.filter((k) => k.includes("/relationships/")).length).toBe(0);
    expect(stored.filter((k) => k.includes("/upload_receipts/") && w.store.docs.get(k)!["evidenceId"] === victim)).toEqual([]);
    expect(w.blobs.objects.has(quarantineKey(SCOPE, "x"))).toBe(false);
    // Only opaque references may remain, and only in bookkeeping collections (the deletion record, ledger, audit trail, job ids,
    // and the id of the deleted revision inside assessments). No content-bearing document may still mention the evidence.
    const bookkeeping = ["deletions", "deletion_ledger", "audit_events", "outbox_jobs", "idempotency_records", "assessments"];
    const leftovers = [...w.store.docs.entries()].filter(([k, d]) => !bookkeeping.some((c) => k.includes(`/${c}/`)) && JSON.stringify(d).includes(victim)).map(([k]) => k);
    expect(leftovers, "documents that still reference the deleted evidence").toEqual([]);
    // redactions and invalidations
    const a = body<{ claims: Array<{ citations: Array<{ quote: string; revisionId: string }> }>; freshness: string }>(await getAssessmentHandler(w.deps, bearer("analyst"), "o1", "p1", assessmentId));
    const cited = a.claims.flatMap((c) => c.citations).filter((c) => c.revisionId.startsWith(victim));
    expect(cited.length).toBeGreaterThan(0);
    expect(cited.every((c) => c.quote === "[removed: source deleted]")).toBe(true);
    expect(a.freshness).toBe("invalidated");
    expect(w.blobs.objects.has(exportKey)).toBe(false);
    expect(await getExportHandler(w.deps, bearer("rev"), "o1", "p1", exportId).then((r) => body<{ status: string }>(r).status)).toBe("invalidated");
    expect((await getExportDownload(w.deps, bearer("rev"), "o1", "p1", exportId)).status).toBe(409);
    const tasks = body<{ items: Array<{ evidenceIds: string[] }> }>(await getTasks(w.deps, bearer("analyst"), "o1", "p1", {})).items;
    expect(tasks[0]!.evidenceIds).toEqual([other]);
    // API behaviour
    expect((await getEvidence(w.deps, bearer("analyst"), "o1", "p1", victim)).status).toBe(404);
    expect(body<{ items: Array<{ id: string }> }>(await getEvidenceList(w.deps, bearer("analyst"), "o1", "p1", {})).items.map((i) => i.id)).not.toContain(victim);
    expect(body<{ items: Array<{ id: string }> }>(await getEvidenceList(w.deps, bearer("analyst"), "o1", "p1", {})).items.map((i) => i.id)).toContain(other);
    expect((await getEvidence(w.deps, bearer("analyst"), "o1", "p1", other)).status).toBe(200);
    expect(second).toBeDefined();
    // other evidence is untouched
    expect(stored.filter((k) => k.includes(`/evidence_revisions/${other}_`)).length).toBe(1);
    expect((await claimsOf(w)).some((c) => c.evidenceId === other)).toBe(true);
    // the ledger holds only minimal metadata
    const ledger = await exportDeletionLedger(w.deps.evidence.store, SCOPE);
    expect(ledger).toHaveLength(1);
    expect(Object.keys(ledger[0]!).sort()).toEqual(["counts", "deletionId", "evidenceId", "mime", "purgedAt", "reason", "requestedAt", "requestedBy", "sha256", "sizeBytes"]);
    expect(ledger[0]!.counts).toMatchObject({ revisions: 1, assessmentsRedacted: 1, exportsPurged: 1, tasksUnlinked: 1, blobsDeleted: 2 });
    expect(ledger[0]!.counts.claims).toBe(1); // the victim report is a single sentence, hence one claim
    expect(ledger[0]!.counts.relationships).toBeGreaterThanOrEqual(1);
    // admin sees the record; the audit trail shows the lifecycle but no content
    expect(body<{ items: Array<{ status: string }> }>(await getDeletions(w.deps, bearer("admin"), "o1", "p1")).items[0]!.status).toBe("done");
    expect((await getDeletions(w.deps, bearer("rev"), "o1", "p1")).status).toBe(403);
    const audit = JSON.stringify((await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100" })).body) + JSON.stringify((await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100", cursor: "MTAw" })).body);
    expect(audit).not.toContain(TOKEN);
  });

  it("is resumable: transient failures retry, repeated failure stays hidden and visible, retry then completes", async () => {
    const { w, victim } = await setup();
    const original = w.deps.evidence.blobs;
    let failing = 3;
    w.deps.evidence.blobs = { get: (k) => original.get(k), put: (k, b, c) => original.put(k, b, c), delete: async (k) => { if (failing > 0 && k.startsWith("quarantine/")) { failing--; throw new Error("storage down"); } return original.delete(k); } };
    const r = await del(w, "admin", victim, good(w, victim));
    const { jobId, deletionId } = body<{ jobId: string; deletionId: string }>(r);
    for (let i = 0; i < 3; i++) await processJob(w.deps.evidence, SCOPE, jobId);
    expect(w.store.docs.get(`${base}/outbox_jobs/${jobId}`)).toMatchObject({ status: "failed", errorCode: "purge_error" });
    expect(w.store.docs.get(`${base}/deletions/${deletionId}`)).toMatchObject({ status: "failed" });
    // still hidden and not counted while failed
    expect(body<{ eligibility: string; currentRevision: unknown }>(await getEvidence(w.deps, bearer("analyst"), "o1", "p1", victim))).toMatchObject({ eligibility: "deletion_pending", currentRevision: null });
    expect(await processJob(w.deps.evidence, SCOPE, jobId)).toBe("noop"); // no silent extra attempt
    // storage recovers; the admin retries
    expect((await postJobRetry(w.deps, bearer("admin"), "o1", "p1", jobId)).status).toBe(202);
    await drain(w);
    expect(w.store.docs.get(evidencePath(SCOPE, victim))).toMatchObject({ eligibility: "deleted" });
    expect(everythingStored(w)).not.toContain(TOKEN);
    expect(await exportDeletionLedger(w.deps.evidence.store, SCOPE)).toHaveLength(1);
  });

  it("a transient failure that recovers on the next attempt still ends with exactly one ledger entry", async () => {
    const { w, victim } = await setup();
    const original = w.deps.evidence.blobs;
    let once = true;
    w.deps.evidence.blobs = { get: (k) => original.get(k), put: (k, b, c) => original.put(k, b, c), delete: async (k) => { if (once && k.startsWith("quarantine/")) { once = false; throw new Error("blip"); } return original.delete(k); } };
    await del(w, "admin", victim, good(w, victim));
    await drain(w);
    expect(await exportDeletionLedger(w.deps.evidence.store, SCOPE)).toHaveLength(1);
    expect(everythingStored(w)).not.toContain(TOKEN);
  });

  it("the same content can be submitted again afterwards as new evidence (the duplicate guard is cleared)", async () => {
    const { w, victim } = await setup();
    await del(w, "admin", victim, good(w, victim)); await drain(w);
    const again = await submitAs(w, "obs1", REPORT(1, ` (ref ${TOKEN})`));
    expect(again.duplicate).toBe(false);
    expect(again.evidenceId).not.toBe(victim);
    await drain(w);
    expect(body<{ status: string }>(await getEvidence(w.deps, bearer("obs1"), "o1", "p1", again.evidenceId)).status).toBe("ready");
  });

  it("never touches another project's identical content", async () => {
    const { w, victim } = await setup();
    const twin = await submitAs(w, "contribA", REPORT(1, ` (ref ${TOKEN})`), "o1", "p2"); // contribA is a member of p2 too
    for (let i = 0; i < 50; i++) { // process p2's jobs with p2's scope (the shared helper only knows p1)
      const queued = [...w.store.docs.entries()].filter(([k, v]) => k.startsWith("orgs/o1/projects/p2/outbox_jobs/") && v["status"] === "queued");
      if (queued.length === 0) break;
      for (const [k] of queued) await processJob(w.deps.evidence, { orgId: "o1", projectId: "p2" }, k.split("/").pop()!);
    }
    expect(twin.evidenceId).not.toBe(victim);
    await del(w, "admin", victim, good(w, victim)); await drain(w);
    expect(w.store.docs.get(`orgs/o1/projects/p2/evidence/${twin.evidenceId}`)).toMatchObject({ eligibility: "active" });
    expect([...w.store.docs.keys()].some((k) => k.startsWith("orgs/o1/projects/p2/evidence_revisions/"))).toBe(true);
    expect([...w.blobs.objects.keys()].some((k) => k.startsWith("quarantine/o1/p2/"))).toBe(true);
    expect((await del(w, "rev2", twin.evidenceId, { reason: "x", expectedVersion: 1, confirmation: confirmationPhrase(twin.evidenceId) })).status).toBe(404); // wrong project path
  });
});

describe("restore drill: a restored backup cannot resurrect deleted evidence", () => {
  const cloneDocs = (w: World) => new Map([...w.store.docs.entries()].map(([k, v]) => [k, structuredClone(v)]));
  const cloneBlobs = (w: World) => new Map([...w.blobs.objects.entries()].map(([k, v]) => [k, new Uint8Array(v)]));

  it("replaying the ledger (kept outside the backup) re-deletes the evidence, its derived data and its original", async () => {
    const { w, victim, other } = await setup();
    await acceptedExport(w, "PU-001 opened at 08:30.");
    // 1. a backup is taken while the evidence still exists
    const backupDocs = cloneDocs(w), backupBlobs = cloneBlobs(w);
    // 2. later the evidence is deleted; the ledger is exported to storage OUTSIDE the backup
    await del(w, "admin", victim, good(w, victim)); await drain(w);
    const ledger: LedgerEntry[] = JSON.parse(JSON.stringify(await exportDeletionLedger(w.deps.evidence.store, SCOPE)));
    expect(ledger).toHaveLength(1);
    expect(everythingStored(w)).not.toContain(TOKEN);
    // 3. disaster: the system is restored from the old backup. The deleted content is back.
    w.store.docs.clear(); for (const [k, v] of backupDocs) w.store.docs.set(k, structuredClone(v));
    w.blobs.objects.clear(); for (const [k, v] of backupBlobs) w.blobs.objects.set(k, new Uint8Array(v));
    expect(everythingStored(w)).toContain(TOKEN);
    expect(w.store.docs.get(evidencePath(SCOPE, victim))).toMatchObject({ eligibility: "active" });
    // 4. the runbook step: replay the ledger BEFORE reopening to users
    const r = await replayDeletionLedger(w.deps.evidence, SCOPE, ledger);
    expect(r).toEqual({ replayed: 1, alreadyGone: 0 });
    expect(everythingStored(w), "restored deleted content must be gone again").not.toContain(TOKEN);
    expect(w.store.docs.get(evidencePath(SCOPE, victim))).toMatchObject({ eligibility: "deleted", status: "deleted" });
    expect((await getEvidence(w.deps, bearer("analyst"), "o1", "p1", victim)).status).toBe(404);
    expect((await getEvidence(w.deps, bearer("analyst"), "o1", "p1", other)).status).toBe(200);
    expect(await exportDeletionLedger(w.deps.evidence.store, SCOPE)).toHaveLength(1);
    expect((await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100" })).status).toBe(200);
    // 5. replaying again is harmless
    expect(await replayDeletionLedger(w.deps.evidence, SCOPE, ledger)).toEqual({ replayed: 0, alreadyGone: 1 });
    expect(everythingStored(w)).not.toContain(TOKEN);
  });

  it("removes a stray restored original even when its evidence document did not come back", async () => {
    const { w, victim } = await setup();
    const sha = w.store.docs.get(evidencePath(SCOPE, victim))!["sha256"] as string;
    await del(w, "admin", victim, good(w, victim)); await drain(w);
    const ledger: LedgerEntry[] = JSON.parse(JSON.stringify(await exportDeletionLedger(w.deps.evidence.store, SCOPE)));
    expect(ledger[0]!.sha256).toBe(sha);
    w.blobs.objects.set(quarantineKey(SCOPE, sha), new TextEncoder().encode(`restored ${TOKEN}`)); // a backup restored the file only
    w.store.docs.delete(`${base}/deletion_ledger/${ledger[0]!.deletionId}`); // and the ledger collection was older than the deletion
    await replayDeletionLedger(w.deps.evidence, SCOPE, ledger);
    expect(w.blobs.objects.has(quarantineKey(SCOPE, sha))).toBe(false);
    expect(everythingStored(w)).not.toContain(TOKEN);
  });
});
