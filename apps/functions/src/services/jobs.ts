import { decodeText, assertSameScope, sha256Hex, hasRoleAtLeast, type Scope } from "@evidencegap/domain";
import type { Role } from "@evidencegap/contracts";
import { evidencePath, jobPath, revisionPath, type EvidenceDeps } from "./evidence.js";
import { appendAuditEvent } from "./transactional.js";
import { enqueueClaimsJob, processClaimsJob } from "./claims.js";
import { processAnalyseJob } from "./relationships.js";
import { enqueueTriageJob, processTriageJob } from "./triage.js";
import { processAssessJob } from "./conclusions.js";
import { processExportJob } from "./exports.js";
import { processPurgeJob } from "./deletion.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";

export { MAX_ATTEMPTS, type JobOutcome };

type Failure = { code: string; retryable: boolean };

/** Runs whichever worker matches the job document's type. Unknown types are ignored (fail closed). */
export async function processJob(deps: EvidenceDeps, scope: Scope, jobKey: string): Promise<JobOutcome> {
  const job = await deps.store.get(jobPath(scope, jobKey));
  if (job?.["type"] === "extract") return processExtractionJob(deps, scope, jobKey);
  if (job?.["type"] === "propose_claims") return processClaimsJob(deps, scope, jobKey);
  if (job?.["type"] === "triage_incident") return processTriageJob(deps, scope, jobKey);
  if (job?.["type"] === "analyse_relationships") return processAnalyseJob(deps, scope, jobKey);
  if (job?.["type"] === "assess_conclusion") return processAssessJob(deps, scope, jobKey);
  if (job?.["type"] === "build_export") return processExportJob(deps, scope, jobKey);
  if (job?.["type"] === "purge_evidence") return processPurgeJob(deps, scope, jobKey);
  return "noop";
}

/**
 * Extraction worker for one job. Claim (queued→running) and commit are separate transactions; the commit
 * re-reads the job and evidence and aborts unless this attempt still holds the lease and the evidence is still
 * active, so a late or duplicate delivery can never overwrite a newer result (at-least-once safe).
 * `ready` means extraction completed, not that the content is verified or true.
 */
export async function processExtractionJob(deps: EvidenceDeps, scope: Scope, jobKey: string): Promise<JobOutcome> {
  const claim = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(scope, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "extract") return null;
    try { assertSameScope(scope, job); } catch { return null; }
    const evidenceId = (job["resourceIds"] as Record<string, string> | undefined)?.["evidenceId"];
    if (!evidenceId) return null;
    const ev = await tx.get(evidencePath(scope, evidenceId));
    if (!ev) { tx.set(jobPath(scope, jobKey), { ...job, status: "cancelled", errorCode: "evidence_missing" }); return "cancelled" as const; }
    try { assertSameScope(scope, ev); } catch { tx.set(jobPath(scope, jobKey), { ...job, status: "cancelled", errorCode: "scope_mismatch" }); return "cancelled" as const; }
    if (ev["eligibility"] !== "active") { tx.set(jobPath(scope, jobKey), { ...job, status: "cancelled", errorCode: "not_eligible" }); return "cancelled" as const; }
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(scope, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    tx.set(evidencePath(scope, evidenceId), { ...ev, status: "extracting" });
    return { evidenceId, attempt, blobKey: String(ev["blobKey"]), mime: String(ev["mime"]), sha256: String(ev["sha256"]) };
  });
  if (claim === null) return "noop";
  if (claim === "cancelled") return "cancelled";

  // ---- work (outside any transaction) ----
  let text: string | null = null;
  let failure: Failure | null = null;
  try {
    const bytes = await deps.blobs.get(claim.blobKey);
    if (!bytes) failure = { code: "blob_missing", retryable: false };
    else if (sha256Hex(bytes) !== claim.sha256) failure = { code: "checksum_mismatch", retryable: false };
    else if (claim.mime !== "text/plain") failure = { code: "extraction_unsupported", retryable: false }; // PDF/image OCR is not built yet
    else {
      const d = decodeText(bytes);
      if (d.ok) text = d.text; else failure = { code: d.code, retryable: false };
    }
  } catch {
    failure = { code: "blob_read_failed", retryable: true };
  }

  // ---- commit ----
  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(scope, jobKey));
    const ev = await tx.get(evidencePath(scope, claim.evidenceId));
    const nowIso = deps.now().toISOString();
    if (!job || !ev || job["status"] !== "running" || job["attempts"] !== claim.attempt || ev["eligibility"] !== "active" || ev["status"] !== "extracting") return "aborted";

    if (text !== null) {
      const revId = `${claim.evidenceId}_r1`;
      const existing = await tx.get(revisionPath(scope, revId));
      if (!existing) {
        tx.set(revisionPath(scope, revId), {
          schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, evidenceId: claim.evidenceId, sequence: 1,
          text, textSha256: sha256Hex(text), createdBy: "system:extraction", reason: "initial extraction", createdAt: nowIso, extractionStatus: "complete",
        });
      }
      tx.set(evidencePath(scope, claim.evidenceId), { ...ev, status: "ready", currentRevisionId: revId });
      tx.set(jobPath(scope, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: nowIso });
      await enqueueClaimsJob(tx, scope, claim.evidenceId, revId, String(job["submittedBy"] ?? ""), nowIso);
      await enqueueTriageJob(tx, scope, claim.evidenceId, revId, String(job["submittedBy"] ?? ""), nowIso);
      await appendAuditEvent(tx, scope, { actorId: null, action: "evidence.extracted", entityId: claim.evidenceId, metadata: { attempt: claim.attempt } }, nowIso);
      return "succeeded";
    }

    const f = failure ?? { code: "unknown", retryable: false };
    if (f.retryable && claim.attempt < MAX_ATTEMPTS) {
      tx.set(jobPath(scope, jobKey), { ...job, status: "queued", errorCode: f.code });
      tx.set(evidencePath(scope, claim.evidenceId), { ...ev, status: "quarantined" });
      return "requeued";
    }
    tx.set(jobPath(scope, jobKey), { ...job, status: "failed", errorCode: f.code, finishedAt: nowIso });
    tx.set(evidencePath(scope, claim.evidenceId), { ...ev, status: "failed" });
    await appendAuditEvent(tx, scope, { actorId: null, action: "evidence.extraction_failed", entityId: claim.evidenceId, metadata: { errorCode: f.code, attempt: claim.attempt } }, nowIso);
    return "failed";
  });
}

export type RetryResult = "queued" | "not_found" | "not_failed";

/** Manual retry of a failed job: submitter or analyst+ only. Starts a fresh attempt budget for the same revision. */
export async function retryJob(deps: EvidenceDeps, scope: Scope, actorId: string, role: Role, jobKey: string): Promise<RetryResult> {
  return deps.store.runTx(async (tx): Promise<RetryResult> => {
    const job = await tx.get(jobPath(scope, jobKey));
    if (!job) return "not_found";
    try { assertSameScope(scope, job); } catch { return "not_found"; }
    if (!(hasRoleAtLeast(role, "analyst") || job["submittedBy"] === actorId)) return "not_found";
    if (job["status"] !== "failed") return "not_failed";
    const ids = (job["resourceIds"] as Record<string, string> | undefined) ?? {};
    const nowIso = deps.now().toISOString();
    const retries = (typeof job["manualRetries"] === "number" ? job["manualRetries"] : 0) + 1;
    let entityId = jobKey;
    if (job["type"] === "extract") {
      // Extraction jobs also reset the evidence's processing status.
      const evidenceId = ids["evidenceId"];
      const ev = evidenceId ? await tx.get(evidencePath(scope, evidenceId)) : null;
      if (!evidenceId || !ev) return "not_found";
      try { assertSameScope(scope, ev); } catch { return "not_found"; }
      tx.set(evidencePath(scope, evidenceId), { ...ev, status: "quarantined" });
      entityId = evidenceId;
    } else if (job["type"] === "assess_conclusion") {
      const assessmentId = ids["assessmentId"];
      const a = assessmentId ? await tx.get(`orgs/${scope.orgId}/projects/${scope.projectId}/assessments/${assessmentId}`) : null;
      if (!assessmentId || !a) return "not_found";
      try { assertSameScope(scope, a); } catch { return "not_found"; }
      tx.set(`orgs/${scope.orgId}/projects/${scope.projectId}/assessments/${assessmentId}`, { ...a, runStatus: "queued", errorCode: null });
      entityId = assessmentId;
    } else if (ids["evidenceId"]) entityId = ids["evidenceId"];
    tx.set(jobPath(scope, jobKey), { ...job, status: "queued", attempts: 0, errorCode: null, manualRetries: retries });
    await appendAuditEvent(tx, scope, { actorId, action: "job.retry_requested", entityId, metadata: { manualRetries: retries } }, nowIso);
    return "queued";
  });
}
