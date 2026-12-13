import { randomUUID } from "node:crypto";
import { assertSameScope, type Scope } from "@evidencegap/domain";
import { evidencePath, jobPath, revisionPath, sourcePath, type EvidenceDeps } from "./evidence.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";
import type { DocStore, ListQuery } from "./store.js";
import { appendAuditEvent, enqueueOutboxJob, type Tx } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const deletionPath = (s: Scope, id: string) => `${base(s)}/deletions/${id}`;
export const ledgerPath = (s: Scope, id: string) => `${base(s)}/deletion_ledger/${id}`;
const REMOVED = "[removed: source deleted]";
const CHUNK = 100; // operations per transaction, well inside Firestore's 500-write limit

export const confirmationPhrase = (evidenceId: string) => `DELETE ${evidenceId.slice(0, 8)}`;

export interface PurgeCounts { revisions: number; claims: number; claimRevisions: number; relationships: number; assessmentsRedacted: number; snapshotsRedacted: number; exportsPurged: number; tasksUnlinked: number; receipts: number; blobsDeleted: number }
const zero = (): PurgeCounts => ({ revisions: 0, claims: 0, claimRevisions: 0, relationships: 0, assessmentsRedacted: 0, snapshotsRedacted: 0, exportsPurged: 0, tasksUnlinked: 0, receipts: 0, blobsDeleted: 0 });

/** The ONLY thing that survives a purge, besides an empty tombstone: no text, no pseudonym, no excerpt, no submitter. */
export interface LedgerEntry {
  deletionId: string; evidenceId: string; sha256: string | null; mime: string | null; sizeBytes: number | null;
  requestedBy: string; requestedAt: string; purgedAt: string; reason: string; counts: PurgeCounts;
}

export type DelError = { ok: false; status: 400 | 404 | 409; code: "invalid_request" | "not_found" | "conflict"; message: string };
const fail = (status: DelError["status"], code: DelError["code"], message: string): DelError => ({ ok: false, status, code, message });

/* ------------------------------------------------------------------ request */

/**
 * Admin request to delete evidence permanently. The evidence becomes `deletion_pending` immediately (hidden, never retrieved,
 * never counted, every dependent assessment and export becomes invalid) and a purge job is queued. The typed confirmation, a reason
 * and the current version are all required. Deleting cannot be undone.
 */
export async function requestDeletion(deps: EvidenceDeps, s: Scope, actor: string, evidenceId: string, input: { reason: string; expectedVersion: number; confirmation: string }):
  Promise<{ ok: true; status: 202; body: { deletionId: string; jobId: string } } | DelError> {
  if (input.confirmation !== confirmationPhrase(evidenceId)) return fail(400, "invalid_request", `Type "${confirmationPhrase(evidenceId)}" to confirm`);
  const deletionId = (deps.newId ?? randomUUID)();
  const jobKey = `purge-${deletionId}`;
  const nowIso = deps.now().toISOString();
  return deps.store.runTx(async (tx) => {
    const ev = await tx.get(evidencePath(s, evidenceId));
    try { assertSameScope(s, ev); } catch { return fail(404, "not_found", "Evidence not found"); }
    if (!ev || ev["eligibility"] === "deleted") return fail(404, "not_found", "Evidence not found");
    if (ev["eligibility"] === "deletion_pending") return fail(409, "conflict", "Deletion of this evidence is already in progress");
    if (ev["version"] !== input.expectedVersion) return fail(409, "conflict", "Evidence changed since you loaded it; reload and try again");
    tx.set(evidencePath(s, evidenceId), { ...ev, eligibility: "deletion_pending", version: Number(ev["version"]) + 1, deletionId });
    tx.set(deletionPath(s, deletionId), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId, status: "queued", requestedBy: actor, requestedAt: nowIso, reason: input.reason,
      sha256: ev["sha256"] ?? null, mime: ev["mime"] ?? null, sizeBytes: typeof ev["sizeBytes"] === "number" ? ev["sizeBytes"] : null, counts: null, errorCode: null, jobId: jobKey,
    });
    await enqueueOutboxJob(tx, s, { dedupeKey: jobKey, type: "purge_evidence", resourceIds: { evidenceId, deletionId }, extra: { submittedBy: actor, errorCode: null } }, nowIso);
    await appendAuditEvent(tx, s, { actorId: actor, action: "evidence.deletion_requested", entityId: evidenceId, metadata: { deletionId } }, nowIso);
    return { ok: true as const, status: 202 as const, body: { deletionId, jobId: jobKey } };
  });
}

/* ------------------------------------------------------------------ purge core (idempotent, resumable, chunked) */

type Mutation = { path: string; fn: (doc: Record<string, unknown>) => Record<string, unknown> | null | undefined };

async function listAll(store: DocStore, collection: string, field: string, value: string): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const out: Array<{ id: string; data: Record<string, unknown> }> = [];
  let after: ListQuery["after"];
  for (let guard = 0; guard < 200; guard++) {
    const rows = await store.list(collection, { whereEq: [field, value], orderBy: field, ...(after ? { after } : {}), limit: 200 });
    out.push(...rows);
    if (rows.length < 200) break;
    const last = rows[rows.length - 1]!;
    after = [value, last.id];
  }
  return out;
}

async function scan(store: DocStore, collection: string): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const out: Array<{ id: string; data: Record<string, unknown> }> = [];
  let after: ListQuery["after"];
  for (let guard = 0; guard < 200; guard++) {
    const rows = await store.list(collection, { orderBy: "createdAt", ...(after ? { after } : {}), limit: 200 });
    out.push(...rows);
    if (rows.length < 200) break;
    const last = rows[rows.length - 1]!;
    after = [String(last.data["createdAt"]), last.id];
  }
  return out;
}

async function applyMutations(store: DocStore, muts: Mutation[]): Promise<void> {
  for (let i = 0; i < muts.length; i += CHUNK) {
    const chunk = muts.slice(i, i + CHUNK);
    await store.runTx(async (tx: Tx) => {
      for (const m of chunk) {
        const cur = await tx.get(m.path);
        if (!cur) continue;
        const next = m.fn(cur);
        if (next === null) tx.delete(m.path); else if (next !== undefined) tx.set(m.path, next);
      }
    });
  }
}

/**
 * Removes everything derived from one evidence item and its original. Safe to run again after a crash or on a restored backup:
 * every step tolerates data that is already gone. The evidence document itself is turned into a tombstone by `finalize`, LAST,
 * so an interrupted run can find its way back to the remaining derived documents.
 */
export async function purgeCore(deps: EvidenceDeps, s: Scope, evidenceId: string, known: { sha256: string | null; blobKey: string | null } | null): Promise<PurgeCounts> {
  const st = deps.store;
  const counts = zero();
  const ev = await st.get(evidencePath(s, evidenceId));
  const sha = (ev?.["sha256"] as string | undefined) ?? known?.sha256 ?? null;
  const blobKey = (ev?.["blobKey"] as string | undefined) ?? known?.blobKey ?? (sha ? `quarantine/${s.orgId}/${s.projectId}/${sha}` : null);

  const revisions = await listAll(st, `${base(s)}/evidence_revisions`, "evidenceId", evidenceId);
  const revisionIds = new Set(revisions.map((r) => r.id));
  const claims = await listAll(st, `${base(s)}/claims`, "evidenceId", evidenceId);
  const rels = [...await listAll(st, `${base(s)}/relationships`, "leftEvidenceId", evidenceId), ...await listAll(st, `${base(s)}/relationships`, "rightEvidenceId", evidenceId)];
  const relById = new Map(rels.map((r) => [r.id, r]));

  // 1. Redact excerpts that were copied into assessments, snapshots and exports; keep the records, drop the evidence content.
  const assessments = await scan(st, `${base(s)}/assessments`);
  const citing = assessments.filter((a) => ((a.data["citedRevisionIds"] as string[] | undefined) ?? []).some((r) => revisionIds.has(r)));
  const citingIds = new Set(citing.map((a) => a.id));
  await applyMutations(st, citing.map((a) => ({
    path: `${base(s)}/assessments/${a.id}`,
    fn: (d) => {
      const claimsArr = ((d["claims"] as Array<{ citations?: Array<{ revisionId: string; quote: string }> }> | undefined) ?? []).map((c) => ({ ...c, citations: (c.citations ?? []).map((q) => (revisionIds.has(q.revisionId) ? { ...q, quote: REMOVED } : q)) }));
      return { ...d, claims: claimsArr, redactedAt: deps.now().toISOString() };
    },
  })));
  counts.assessmentsRedacted = citing.length;

  // Snapshots keep observations (location and time) and the ids of claims that sit in contradiction suggestions: both derive from the evidence.
  const claimIds = new Set(claims.map((c) => c.id));
  type Manifest = { observations?: Array<{ e: string }>; conflictedClaimIds?: string[] };
  const snapshots = await scan(st, `${base(s)}/snapshots`);
  const dirty = snapshots.filter((x) => {
    const m = x.data["manifest"] as Manifest | undefined;
    return (m?.observations ?? []).some((o) => o.e === evidenceId) || (m?.conflictedClaimIds ?? []).some((c) => claimIds.has(c));
  });
  await applyMutations(st, dirty.map((x) => ({
    path: `${base(s)}/snapshots/${x.id}`,
    fn: (d) => {
      const m = d["manifest"] as Manifest;
      return {
        ...d,
        manifest: { ...m, observations: (m.observations ?? []).filter((o) => o.e !== evidenceId), conflictedClaimIds: (m.conflictedClaimIds ?? []).filter((c) => !claimIds.has(c)) },
        invalidatedAt: deps.now().toISOString(), redacted: true,
      };
    },
  })));
  counts.snapshotsRedacted = dirty.length;

  const exportsAll = await scan(st, `${base(s)}/exports`);
  const affected = exportsAll.filter((x) => citingIds.has(String(x.data["assessmentId"])));
  for (const x of affected) { const key = x.data["storageKey"]; if (typeof key === "string") { await deps.blobs.delete(key); counts.blobsDeleted++; } }
  await applyMutations(st, affected.map((x) => ({
    path: `${base(s)}/exports/${x.id}`,
    fn: (d) => ({ ...d, status: "invalidated", storageKey: null, sha256: null, sizeBytes: null, invalidatedAt: deps.now().toISOString(), invalidationReason: "A cited source was permanently deleted.", purgedAt: deps.now().toISOString() }),
  })));
  counts.exportsPurged = affected.length;

  // 2. Unlink the evidence from tasks (the task itself is not evidence and stays).
  const tasks = await scan(st, `${base(s)}/tasks`);
  const linked = tasks.filter((t) => ((t.data["evidenceIds"] as string[] | undefined) ?? []).includes(evidenceId));
  await applyMutations(st, linked.map((t) => ({
    path: `${base(s)}/tasks/${t.id}`,
    fn: (d) => ({ ...d, evidenceIds: ((d["evidenceIds"] as string[]) ?? []).filter((x) => x !== evidenceId) }),
  })));
  counts.tasksUnlinked = linked.length;

  // 3. Delete derived documents and their history.
  const receipts = await listAll(st, `${base(s)}/upload_receipts`, "evidenceId", evidenceId);
  const del: string[] = [];
  for (const r of relById.values()) { del.push(`${base(s)}/relationships/${r.id}`); for (let v = 1; v <= Number(r.data["version"] ?? 1); v++) del.push(`${base(s)}/relationship_revisions/${r.id}_${v}`); }
  counts.relationships = relById.size;
  for (const c of claims) { del.push(`${base(s)}/claims/${c.id}`); for (let v = 1; v <= Number(c.data["version"] ?? 1); v++) { del.push(`${base(s)}/claim_revisions/${c.id}_${v}`); counts.claimRevisions++; } }
  counts.claims = claims.length;
  // Triage suggestions copy an excerpt of the text, so they go with the evidence.
  const tri = await st.get(`${base(s)}/triage/${evidenceId}`);
  if (tri) { del.push(`${base(s)}/triage/${evidenceId}`); for (let v = 1; v <= Number(tri["version"] ?? 1); v++) del.push(`${base(s)}/triage_revisions/${evidenceId}_${v}`); }
  // A problem report about this evidence may quote it: its text goes, the record of how it was handled stays.
  const aboutIt = (await scan(st, `${base(s)}/complaints`)).filter((c) => c.data["subjectId"] === evidenceId);
  await applyMutations(st, aboutIt.map((c) => ({ path: `${base(s)}/complaints/${c.id}`, fn: (d) => ({ ...d, message: REMOVED, redactedAt: deps.now().toISOString() }) })));
  for (const r of revisions) del.push(revisionPath(s, r.id));
  counts.revisions = revisions.length;
  for (const r of receipts) del.push(`${base(s)}/upload_receipts/${r.id}`);
  counts.receipts = receipts.length;
  if (ev?.["sourceId"]) del.push(sourcePath(s, String(ev["sourceId"])));
  if (sha) {
    const guard = await st.get(`${base(s)}/evidence_by_checksum/${sha}`);
    if (guard && guard["evidenceId"] === evidenceId) del.push(`${base(s)}/evidence_by_checksum/${sha}`);
  }
  for (let i = 0; i < del.length; i += CHUNK) await st.runTx(async (tx) => { for (const p of del.slice(i, i + CHUNK)) tx.delete(p); });

  // 4. The original object. Content-addressed per project, so the key is derived from the checksum even if the document is gone.
  if (blobKey) { await deps.blobs.delete(blobKey); counts.blobsDeleted++; }
  return counts;
}

/** Final transaction: tombstone, ledger entry, deletion record and audit event together. */
async function finalize(deps: EvidenceDeps, s: Scope, deletionId: string, evidenceId: string, counts: PurgeCounts, replay: boolean): Promise<void> {
  const nowIso = deps.now().toISOString();
  await deps.store.runTx(async (tx) => {
    const ev = await tx.get(evidencePath(s, evidenceId));
    const rec = await tx.get(deletionPath(s, deletionId));
    const prevVersion = typeof ev?.["version"] === "number" ? ev["version"] : 1;
    tx.set(evidencePath(s, evidenceId), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, eligibility: "deleted", status: "deleted", deletedAt: nowIso, deletionId, version: prevVersion + 1 });
    const entry: LedgerEntry = {
      deletionId, evidenceId, sha256: (rec?.["sha256"] as string | null) ?? null, mime: (rec?.["mime"] as string | null) ?? null, sizeBytes: typeof rec?.["sizeBytes"] === "number" ? rec["sizeBytes"] : null,
      requestedBy: String(rec?.["requestedBy"] ?? "system"), requestedAt: String(rec?.["requestedAt"] ?? nowIso), purgedAt: nowIso, reason: String(rec?.["reason"] ?? "restore replay"), counts,
    };
    tx.set(ledgerPath(s, deletionId), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, ...entry });
    tx.set(deletionPath(s, deletionId), { ...(rec ?? { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId, requestedBy: entry.requestedBy, requestedAt: entry.requestedAt, reason: entry.reason, sha256: entry.sha256, mime: entry.mime, sizeBytes: entry.sizeBytes, errorCode: null, jobId: null }), status: "done", counts, purgedAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: null, action: replay ? "evidence.purge_replayed" : "evidence.purged", entityId: evidenceId, metadata: { deletionId, claims: counts.claims, relationships: counts.relationships, exportsPurged: counts.exportsPurged } }, nowIso);
  });
}

/** Worker for `purge_evidence`. Retries up to three attempts, then fails visibly (the evidence stays hidden in `deletion_pending`). */
export async function processPurgeJob(deps: EvidenceDeps, s: Scope, jobKey: string): Promise<JobOutcome> {
  const claimed = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(s, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "purge_evidence") return null;
    try { assertSameScope(s, job); } catch { return null; }
    const ids = job["resourceIds"] as Record<string, string> | undefined;
    if (!ids?.["evidenceId"] || !ids["deletionId"]) return null;
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(s, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    const rec = await tx.get(deletionPath(s, ids["deletionId"]));
    if (rec) tx.set(deletionPath(s, ids["deletionId"]), { ...rec, status: "running" });
    return { evidenceId: ids["evidenceId"], deletionId: ids["deletionId"], attempt };
  });
  if (!claimed) return "noop";

  const counts = await purgeCore(deps, s, claimed.evidenceId, null).catch(() => null);

  if (counts) {
    await finalize(deps, s, claimed.deletionId, claimed.evidenceId, counts, false);
    return deps.store.runTx(async (tx): Promise<JobOutcome> => {
      const job = await tx.get(jobPath(s, jobKey));
      if (!job || job["attempts"] !== claimed.attempt) return "aborted";
      tx.set(jobPath(s, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: deps.now().toISOString() });
      return "succeeded";
    });
  }
  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(s, jobKey));
    const rec = await tx.get(deletionPath(s, claimed.deletionId));
    if (!job || job["status"] !== "running" || job["attempts"] !== claimed.attempt) return "aborted";
    if (claimed.attempt < MAX_ATTEMPTS) { tx.set(jobPath(s, jobKey), { ...job, status: "queued", errorCode: "purge_error" }); if (rec) tx.set(deletionPath(s, claimed.deletionId), { ...rec, status: "queued" }); return "requeued"; }
    tx.set(jobPath(s, jobKey), { ...job, status: "failed", errorCode: "purge_error", finishedAt: deps.now().toISOString() });
    if (rec) tx.set(deletionPath(s, claimed.deletionId), { ...rec, status: "failed", errorCode: "purge_error" });
    await appendAuditEvent(tx, s, { actorId: null, action: "evidence.purge_failed", entityId: claimed.evidenceId, metadata: { deletionId: claimed.deletionId } }, deps.now().toISOString());
    return "failed";
  });
}

/* ------------------------------------------------------------------ ledger, listing, restore replay */

export async function exportDeletionLedger(store: DocStore, s: Scope): Promise<LedgerEntry[]> {
  const out: LedgerEntry[] = [];
  let after: ListQuery["after"];
  for (let guard = 0; guard < 200; guard++) {
    const page = await store.list(`${base(s)}/deletion_ledger`, { orderBy: "purgedAt", ...(after ? { after } : {}), limit: 200 });
    for (const r of page) {
      try { assertSameScope(s, r.data); } catch { continue; }
      const d = r.data as unknown as LedgerEntry;
      // Exactly the minimal fields: this is what gets stored outside the backup and replayed after a restore.
      out.push({ deletionId: d.deletionId, evidenceId: d.evidenceId, sha256: d.sha256, mime: d.mime, sizeBytes: d.sizeBytes, requestedBy: d.requestedBy, requestedAt: d.requestedAt, purgedAt: d.purgedAt, reason: d.reason, counts: d.counts });
    }
    if (page.length < 200) break;
    const last = page[page.length - 1]!;
    after = [String(last.data["purgedAt"]), last.id];
  }
  return out;
}

export interface DeletionView { id: string; evidenceId: string; status: "queued" | "running" | "done" | "failed"; requestedBy: string; requestedAt: string; purgedAt: string | null; reason: string; counts: PurgeCounts | null; errorCode: string | null }

export async function listDeletions(store: DocStore, s: Scope): Promise<DeletionView[]> {
  const rows = await store.list(`${base(s)}/deletions`, { orderBy: "requestedAt", direction: "desc", limit: 100 });
  const out: DeletionView[] = [];
  for (const r of rows) {
    try { assertSameScope(s, r.data); } catch { continue; }
    const d = r.data;
    out.push({ id: r.id, evidenceId: String(d["evidenceId"]), status: d["status"] as DeletionView["status"], requestedBy: String(d["requestedBy"]), requestedAt: String(d["requestedAt"]), purgedAt: (d["purgedAt"] as string | undefined) ?? null, reason: String(d["reason"] ?? ""), counts: (d["counts"] as PurgeCounts | null) ?? null, errorCode: (d["errorCode"] as string | null) ?? null });
  }
  return out;
}

/**
 * Restore drill step: after a backup is restored, re-apply every deletion that happened after the backup was taken, using the ledger
 * that was kept OUTSIDE the backup. Idempotent: entries whose evidence is already gone only get their original object removed again.
 * Docs/RUNBOOK_RESTORE.md describes the procedure; this function is what it calls.
 */
export async function replayDeletionLedger(deps: EvidenceDeps, s: Scope, entries: LedgerEntry[]): Promise<{ replayed: number; alreadyGone: number }> {
  let replayed = 0, alreadyGone = 0;
  const known = (e: LedgerEntry) => ({ sha256: e.sha256, blobKey: e.sha256 ? `quarantine/${s.orgId}/${s.projectId}/${e.sha256}` : null });
  for (const e of entries) {
    const ev = await deps.store.get(evidencePath(s, e.evidenceId));
    const gone = !ev || ev["eligibility"] === "deleted";
    if (gone && (await deps.store.get(ledgerPath(s, e.deletionId)))) {
      await purgeCore(deps, s, e.evidenceId, known(e)); // nothing left but a stray restored original, if any
      alreadyGone++;
      continue;
    }
    // Hide the evidence BEFORE purging so a restored, still-active copy cannot be served in between.
    await deps.store.runTx(async (tx) => {
      const cur = await tx.get(evidencePath(s, e.evidenceId));
      if (cur && cur["eligibility"] !== "deleted") tx.set(evidencePath(s, e.evidenceId), { ...cur, eligibility: "deletion_pending", deletionId: e.deletionId });
      const rec = await tx.get(deletionPath(s, e.deletionId));
      if (!rec) tx.set(deletionPath(s, e.deletionId), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId: e.evidenceId, status: "running", requestedBy: e.requestedBy, requestedAt: e.requestedAt, reason: e.reason, sha256: e.sha256, mime: e.mime, sizeBytes: e.sizeBytes, counts: null, errorCode: null, jobId: null });
    });
    const counts = await purgeCore(deps, s, e.evidenceId, known(e));
    await finalize(deps, s, e.deletionId, e.evidenceId, counts, true);
    replayed++;
  }
  return { replayed, alreadyGone };
}
