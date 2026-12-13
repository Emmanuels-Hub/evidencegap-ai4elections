import { randomUUID } from "node:crypto";
import type { Assessment, ExportRecord } from "@evidencegap/contracts";
import {
  assertSameScope, buildExportJson, computeCoverage, detectPersonalData, hasPersonalData, renderMarkdown, sha256Hex,
  type ExportInput, type Scope, type ScopedObservation,
} from "@evidencegap/domain";
import { getAssessment } from "./conclusions.js";
import { jobPath, type EvidenceDeps } from "./evidence.js";
import { IDEMPOTENCY_KEY_RE, readIdempotency, writeIdempotency } from "./idempotency.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";
import { loadPlan } from "./plans.js";
import type { Manifest } from "./snapshots.js";
import { appendAuditEvent, enqueueOutboxJob } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const exportPath = (s: Scope, id: string) => `${base(s)}/exports/${id}`;
const snapshotPath = (s: Scope, id: string) => `${base(s)}/snapshots/${id}`;
export const exportBlobKey = (s: Scope, id: string, ext: string) => `exports/${s.orgId}/${s.projectId}/${id}.${ext}`;
export const EXPORT_NOTE = "Copies that have been downloaded cannot be recalled or invalidated. If a cited source is withdrawn, excluded or revised later, this export becomes invalid in the system and can no longer be downloaded.";

export type ExportError = { ok: false; status: 400 | 404 | 409; code: "idempotency_key_required" | "not_found" | "conflict"; message: string };
const fail = (status: ExportError["status"], code: ExportError["code"], message: string): ExportError => ({ ok: false, status, code, message });

/** Why this assessment cannot be exported right now (or null). Used at request, during build and at every download. */
export function exportBlockers(a: Assessment, decisionVersion: number | null): string[] {
  const out: string[] = [];
  if (a.runStatus !== "succeeded") out.push("The assessment run has not produced a result.");
  if (a.reviewState !== "accepted" && a.reviewState !== "revised") out.push("Only an accepted or revised assessment can be exported; it has not been decided or was rejected.");
  if (decisionVersion !== null && a.reviewVersion !== decisionVersion) out.push("A newer human decision exists than the one this export was requested for.");
  if (a.freshness !== "fresh") out.push(`The assessment is ${a.freshness}: ${a.freshnessReasons.join(" ") || "evidence changed since it was made."}`);
  return out;
}

const toExport = (id: string, d: Record<string, unknown>, validNow: boolean): ExportRecord => ({
  id, assessmentId: String(d["assessmentId"]), format: d["format"] as ExportRecord["format"], status: d["status"] as ExportRecord["status"],
  decisionVersion: Number(d["decisionVersion"]), snapshotId: String(d["snapshotId"]), createdBy: String(d["createdBy"]), createdAt: String(d["createdAt"]), jobId: String(d["jobId"]),
  sha256: (d["sha256"] as string | null) ?? null, sizeBytes: typeof d["sizeBytes"] === "number" ? d["sizeBytes"] : null, errorCode: (d["errorCode"] as string | null) ?? null,
  invalidatedAt: (d["invalidatedAt"] as string | null) ?? null, invalidationReason: (d["invalidationReason"] as string | null) ?? null,
  downloadable: d["status"] === "ready" && validNow, note: EXPORT_NOTE,
});

/** POST exports: checks the current decision and freshness NOW, then queues the build. */
export async function requestExport(deps: EvidenceDeps, s: Scope, actor: string, input: { assessmentId: string; format: "markdown" | "json"; expectedVersion: number; acknowledgePersonalData?: boolean | undefined }, idempotencyKey: string | undefined):
  Promise<{ ok: true; status: 202; body: { exportId: string; jobId: string; status: "queued" } } | ExportError> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return fail(400, "idempotency_key_required", "Idempotency-Key header (8-128 chars) is required");
  const a = await getAssessment(deps.store, s, input.assessmentId);
  if (!a) return fail(404, "not_found", "Assessment not found");
  if (a.reviewVersion !== input.expectedVersion) return fail(409, "conflict", "The assessment's decision changed since you loaded it; reload and try again");
  const blockers = exportBlockers(a, input.expectedVersion);
  if (blockers.length) return fail(409, "conflict", blockers.join(" "));
  // Red line: no unverified accusation naming a person leaves the system silently. The heuristic only warns; a person must acknowledge.
  const flagged = a.claims.some((c) => c.citations.some((q) => hasPersonalData(detectPersonalData(q.quote))));
  if (flagged && input.acknowledgePersonalData !== true) return fail(409, "conflict", "PERSONAL_DATA: a cited excerpt appears to name a person or contain a phone number or email. Check that nothing in it is an unverified accusation, then confirm to export.");
  const now = deps.now();
  const nowIso = now.toISOString();
  const id = (deps.newId ?? randomUUID)();
  const jobKey = `export-${id}`;
  const hash = sha256Hex(JSON.stringify([input.assessmentId, input.format, input.expectedVersion]));
  return deps.store.runTx(async (tx) => {
    const idem = await readIdempotency(tx, s, actor, "POST exports", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return fail(409, "conflict", "Idempotency-Key reused with a different request");
    if (idem?.kind === "replay") return { ok: true as const, status: 202 as const, body: idem.response as { exportId: string; jobId: string; status: "queued" } };
    const cur = await tx.get(`${base(s)}/assessments/${input.assessmentId}`);
    if (!cur || cur["reviewVersion"] !== input.expectedVersion) return fail(409, "conflict", "The assessment's decision changed since you loaded it; reload and try again");
    tx.set(exportPath(s, id), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, assessmentId: input.assessmentId, format: input.format, status: "queued", decisionVersion: input.expectedVersion,
      snapshotId: a.snapshotId, createdBy: actor, createdAt: nowIso, jobId: jobKey, sha256: null, sizeBytes: null, storageKey: null, errorCode: null, invalidatedAt: null, invalidationReason: null,
    });
    await enqueueOutboxJob(tx, s, { dedupeKey: jobKey, type: "build_export", resourceIds: { exportId: id }, extra: { submittedBy: actor, errorCode: null } }, nowIso);
    await appendAuditEvent(tx, s, { actorId: actor, action: "export.requested", entityId: id, metadata: { format: input.format, decisionVersion: input.expectedVersion } }, nowIso);
    const response = { exportId: id, jobId: jobKey, status: "queued" as const };
    writeIdempotency(tx, s, actor, "POST exports", idempotencyKey, hash, response, now.getTime());
    return { ok: true as const, status: 202 as const, body: response };
  });
}

/** Marks an export invalidated (once) when its source is no longer valid. Safe to call repeatedly and concurrently. */
async function invalidate(deps: EvidenceDeps, s: Scope, id: string, reason: string): Promise<void> {
  await deps.store.runTx(async (tx) => {
    const d = await tx.get(exportPath(s, id));
    if (!d || d["status"] === "invalidated") return;
    const nowIso = deps.now().toISOString();
    tx.set(exportPath(s, id), { ...d, status: "invalidated", invalidatedAt: nowIso, invalidationReason: reason });
    await appendAuditEvent(tx, s, { actorId: null, action: "export.invalidated", entityId: id }, nowIso);
  });
}

/** Reads an export, re-checking its source first so a stale export can never look downloadable. */
export async function refreshExport(deps: EvidenceDeps, s: Scope, id: string, cache?: Map<string, Assessment | null>): Promise<{ doc: Record<string, unknown>; valid: boolean } | null> {
  let d = await deps.store.get(exportPath(s, id));
  try { assertSameScope(s, d); } catch { return null; }
  if (!d) return null;
  let valid = false;
  if (d["status"] === "queued" || d["status"] === "building" || d["status"] === "ready") {
    const aid = String(d["assessmentId"]);
    const a = cache?.has(aid) ? cache.get(aid)! : await getAssessment(deps.store, s, aid);
    cache?.set(aid, a);
    const blockers = a ? exportBlockers(a, Number(d["decisionVersion"])) : ["The assessment no longer exists."];
    if (blockers.length) {
      await invalidate(deps, s, id, blockers.join(" "));
      d = await deps.store.get(exportPath(s, id));
    } else valid = true;
  }
  return d ? { doc: d, valid } : null;
}

export async function getExport(deps: EvidenceDeps, s: Scope, id: string): Promise<ExportRecord | null> {
  const r = await refreshExport(deps, s, id);
  return r ? toExport(id, r.doc, r.valid) : null;
}

export async function listExports(deps: EvidenceDeps, s: Scope, assessmentId?: string): Promise<ExportRecord[]> {
  const rows = await deps.store.list(`${base(s)}/exports`, { orderBy: "createdAt", direction: "desc", limit: 50 });
  const cache = new Map<string, Assessment | null>();
  const out: ExportRecord[] = [];
  for (const r of rows) {
    try { assertSameScope(s, r.data); } catch { continue; }
    if (assessmentId && r.data["assessmentId"] !== assessmentId) continue;
    const x = await refreshExport(deps, s, r.id, cache);
    if (x) out.push(toExport(r.id, x.doc, x.valid));
  }
  return out;
}

export type DownloadResult =
  | { ok: true; bytes: Uint8Array; contentType: string; filename: string }
  | { ok: false; status: 404 | 409; code: "not_found" | "conflict"; message: string };

/** Authorised download. The source is re-validated every time; an invalidated or unbuilt export is never served. */
export async function downloadExport(deps: EvidenceDeps, s: Scope, actor: string, id: string): Promise<DownloadResult> {
  const r = await refreshExport(deps, s, id);
  if (!r) return { ok: false, status: 404, code: "not_found", message: "Export not found" };
  if (r.doc["status"] === "invalidated") return { ok: false, status: 409, code: "conflict", message: `This export was invalidated: ${String(r.doc["invalidationReason"] ?? "its source changed")}. Request a new export from a current reviewed assessment.` };
  if (r.doc["status"] !== "ready" || !r.valid) return { ok: false, status: 409, code: "conflict", message: "This export is not ready to download." };
  const bytes = await deps.blobs.get(String(r.doc["storageKey"]));
  if (!bytes || sha256Hex(bytes) !== r.doc["sha256"]) return { ok: false, status: 409, code: "conflict", message: "The stored export failed its integrity check." };
  await deps.store.runTx(async (tx) => { await appendAuditEvent(tx, s, { actorId: actor, action: "export.downloaded", entityId: id }, deps.now().toISOString()); });
  const md = r.doc["format"] === "markdown";
  return { ok: true, bytes, contentType: md ? "text/markdown; charset=utf-8" : "application/json; charset=utf-8", filename: `evidencegap-${id.slice(0, 8)}.${md ? "md" : "json"}` };
}

/**
 * Worker for `build_export`. Re-checks the decision and freshness at the start and again just before publishing (the
 * "during build" check): if the source changed in between, the export is invalidated and never becomes downloadable.
 */
export async function processExportJob(deps: EvidenceDeps, s: Scope, jobKey: string): Promise<JobOutcome> {
  const claimed = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(s, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "build_export") return null;
    try { assertSameScope(s, job); } catch { return null; }
    const exportId = (job["resourceIds"] as Record<string, string> | undefined)?.["exportId"];
    if (!exportId) return null;
    const x = await tx.get(exportPath(s, exportId));
    try { assertSameScope(s, x); } catch { tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: "scope_mismatch" }); return "cancelled" as const; }
    if (!x || x["status"] !== "queued") { tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: "export_not_queued" }); return "cancelled" as const; }
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(s, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    tx.set(exportPath(s, exportId), { ...x, status: "building" });
    return { exportId, attempt };
  });
  if (claimed === null) return "noop";
  if (claimed === "cancelled") return "cancelled";

  let built: { key: string; sha: string; size: number } | null = null;
  let invalidReason: string | null = null;
  let failureCode: string | null = null;
  try {
    const x = await deps.store.get(exportPath(s, claimed.exportId));
    const decisionVersion = Number(x?.["decisionVersion"]);
    const a = await getAssessment(deps.store, s, String(x?.["assessmentId"]));
    const blockers = a ? exportBlockers(a, decisionVersion) : ["The assessment no longer exists."];
    if (!a || blockers.length) invalidReason = blockers.join(" ");
    else {
      const content = await buildContent(deps, s, claimed.exportId, a, String(x!["format"]) as "markdown" | "json", decisionVersion);
      const bytes = new TextEncoder().encode(content);
      const key = exportBlobKey(s, claimed.exportId, x!["format"] === "markdown" ? "md" : "json");
      await deps.blobs.put(key, bytes, x!["format"] === "markdown" ? "text/markdown" : "application/json");
      // Second check, right before publishing.
      const again = await getAssessment(deps.store, s, a.id);
      const b2 = again ? exportBlockers(again, decisionVersion) : ["The assessment no longer exists."];
      if (b2.length) invalidReason = b2.join(" ");
      else built = { key, sha: sha256Hex(bytes), size: bytes.length };
    }
  } catch { failureCode = "build_error"; }

  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(s, jobKey));
    const x = await tx.get(exportPath(s, claimed.exportId));
    const nowIso = deps.now().toISOString();
    if (!job || !x || job["status"] !== "running" || job["attempts"] !== claimed.attempt || x["status"] !== "building") return "aborted";
    if (built) {
      tx.set(exportPath(s, claimed.exportId), { ...x, status: "ready", storageKey: built.key, sha256: built.sha, sizeBytes: built.size, builtAt: nowIso });
      tx.set(jobPath(s, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: nowIso });
      await appendAuditEvent(tx, s, { actorId: null, action: "export.built", entityId: claimed.exportId, metadata: { format: String(x["format"]), sizeBytes: built.size } }, nowIso);
      return "succeeded";
    }
    if (invalidReason !== null) {
      tx.set(exportPath(s, claimed.exportId), { ...x, status: "invalidated", invalidatedAt: nowIso, invalidationReason: invalidReason });
      tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: "invalidated", finishedAt: nowIso });
      await appendAuditEvent(tx, s, { actorId: null, action: "export.invalidated", entityId: claimed.exportId, metadata: { during: "build" } }, nowIso);
      return "cancelled";
    }
    if (claimed.attempt < MAX_ATTEMPTS) { tx.set(jobPath(s, jobKey), { ...job, status: "queued", errorCode: failureCode }); tx.set(exportPath(s, claimed.exportId), { ...x, status: "queued" }); return "requeued"; }
    tx.set(exportPath(s, claimed.exportId), { ...x, status: "failed", errorCode: failureCode ?? "build_error" });
    tx.set(jobPath(s, jobKey), { ...job, status: "failed", errorCode: failureCode ?? "build_error", finishedAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: null, action: "export.failed", entityId: claimed.exportId, metadata: { errorCode: failureCode ?? "build_error" } }, nowIso);
    return "failed";
  });
}

async function buildContent(deps: EvidenceDeps, s: Scope, exportId: string, a: Assessment, format: "markdown" | "json", decisionVersion: number): Promise<string> {
  const decision = a.decisions.find((d) => d.version === decisionVersion);
  if (!decision || (decision.action !== "accept" && decision.action !== "revise")) throw new Error("decision_missing");
  const snap = await deps.store.get(snapshotPath(s, a.snapshotId));
  assertSameScope(s, snap);
  const manifest = snap!["manifest"] as Manifest;
  const plan = manifest.planVersionId ? await loadPlan(deps.store, s, manifest.planVersionId) : null;
  const observations: ScopedObservation[] = manifest.observations.map((o) => ({ claimId: o.c, evidenceId: o.e, revisionId: o.r, locationCode: o.l, eventType: o.t, eventMs: o.m }));
  const cov = computeCoverage(plan?.slots ?? [], observations.map((o) => ({ claimId: o.claimId, locationCode: o.locationCode, eventType: o.eventType, eventMs: o.eventMs })));
  const input: ExportInput = {
    exportId, generatedAt: deps.now().toISOString(), dataMode: deps.synthetic === undefined ? "unspecified" : deps.synthetic ? "synthetic" : "live",
    snapshot: { id: a.snapshotId, sha256: a.snapshotSha256, planVersion: a.snapshot.planVersion, observationCount: a.snapshot.observationCount, cutoff: a.snapshot.cutoff },
    provider: a.provider, conclusion: { id: a.conclusionId, version: a.conclusionVersion, draftText: a.draftText }, assessmentId: a.id,
    claims: a.claims.map((c) => ({ text: c.text, label: c.label, aiLabel: c.aiLabel, overridden: c.overridden, rationale: c.rationale, notes: c.notes, facts: c.facts, citations: c.citations.map((q) => ({ quote: q.quote, revisionId: q.revisionId, start: q.start, end: q.end })), limitations: c.limitations })),
    limitations: a.limitations,
    decision: { version: decision.version, action: decision.action, reason: decision.reason, actorId: decision.actorId, at: decision.at, finalLabels: decision.finalLabels },
    coverage: {
      denominatorLabel: cov.denominatorLabel, applicable: cov.applicable, received: cov.received, percent: cov.percent, notAvailableReason: cov.notAvailableReason, missingCount: cov.missing.length,
      notApplicable: cov.notApplicable.map((n) => ({ locationCode: n.locationCode, eventType: n.eventType, reason: n.reason })), locations: cov.locations,
    },
  };
  const doc = buildExportJson(input);
  return format === "json" ? JSON.stringify(doc, null, 2) + "\n" : renderMarkdown(doc);
}
