import type { Claim, ClaimListResponse, StructuredClaim } from "@evidencegap/contracts";
import { assertSameScope, decodeText, sha256Hex, type Scope } from "@evidencegap/domain";
import { extractClaimsChecked } from "../providers/extract.js";
import { InvalidProviderOutputError, ProviderNotConfiguredError } from "../providers/types.js";
import { evidencePath, jobPath, revisionPath, type EvidenceDeps } from "./evidence.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";
import type { DocStore } from "./store.js";
import { appendAuditEvent, enqueueOutboxJob, type Tx } from "./transactional.js";
import { enqueueTriageJob } from "./triage.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const claimPath = (s: Scope, id: string) => `${base(s)}/claims/${id}`;
export const claimRevisionPath = (s: Scope, id: string, version: number) => `${base(s)}/claim_revisions/${id}_${version}`;
const claimsCollection = (s: Scope) => `${base(s)}/claims`;
export const claimsJobKey = (revisionId: string) => `claims-${revisionId}`;

export function enqueueClaimsJob(tx: Tx, s: Scope, evidenceId: string, revisionId: string, submittedBy: string, nowIso: string) {
  return enqueueOutboxJob(tx, s, {
    dedupeKey: claimsJobKey(revisionId), type: "propose_claims", resourceIds: { evidenceId, revisionId }, extra: { submittedBy, errorCode: null },
  }, nowIso);
}

/**
 * Worker: asks the provider to propose atomic claims for ONE revision. Claims are stored as `proposed` and never
 * count toward coverage until a reviewer confirms them. Output that fails schema or whose citations do not match
 * the exact source text is rejected as a whole (no partial claims).
 */
export async function processClaimsJob(deps: EvidenceDeps, s: Scope, jobKey: string): Promise<JobOutcome> {
  const claim = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(s, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "propose_claims") return null;
    try { assertSameScope(s, job); } catch { return null; }
    const ids = job["resourceIds"] as Record<string, string> | undefined;
    const evidenceId = ids?.["evidenceId"], revisionId = ids?.["revisionId"];
    if (!evidenceId || !revisionId) return null;
    const ev = await tx.get(evidencePath(s, evidenceId));
    const cancel = (code: string) => { tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: code }); return "cancelled" as const; };
    if (!ev) return cancel("evidence_missing");
    try { assertSameScope(s, ev); } catch { return cancel("scope_mismatch"); }
    if (ev["eligibility"] !== "active") return cancel("not_eligible");
    if (ev["currentRevisionId"] !== revisionId) return cancel("superseded");
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(s, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    return { evidenceId, revisionId, attempt, submittedBy: String(job["submittedBy"] ?? ""), language: typeof ev["reportLanguage"] === "string" ? ev["reportLanguage"] : undefined };
  });
  if (claim === null) return "noop";
  if (claim === "cancelled") return "cancelled";

  let proposed: Awaited<ReturnType<typeof extractClaimsChecked>> | null = null;
  let failure: { code: string; retryable: boolean } | null = null;
  try {
    const rev = await deps.store.get(revisionPath(s, claim.revisionId));
    if (!rev) failure = { code: "revision_missing", retryable: false };
    else { assertSameScope(s, rev); proposed = await extractClaimsChecked(deps.provider, String(rev["text"]), claim.language); }
  } catch (e) {
    if (e instanceof ProviderNotConfiguredError) failure = { code: "provider_not_configured", retryable: false };
    else if (e instanceof InvalidProviderOutputError) failure = { code: "invalid_provider_output", retryable: false };
    else failure = { code: "provider_error", retryable: true };
  }

  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(s, jobKey));
    const ev = await tx.get(evidencePath(s, claim.evidenceId));
    const nowIso = deps.now().toISOString();
    if (!job || !ev || job["status"] !== "running" || job["attempts"] !== claim.attempt || ev["eligibility"] !== "active" || ev["currentRevisionId"] !== claim.revisionId) return "aborted";
    if (proposed) {
      for (let i = 0; i < proposed.claims.length; i++) {
        const c = proposed.claims[i]!;
        const id = `${claim.revisionId}_c${String(i + 1).padStart(3, "0")}`;
        if (await tx.get(claimPath(s, id))) continue; // deterministic id: redelivery cannot duplicate claims
        tx.set(claimPath(s, id), {
          schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId: claim.evidenceId, revisionId: claim.revisionId, state: "proposed", version: 1,
          proposition: c.proposition, quote: c.quote, span: c.span, structured: c.structured, decidedBy: null, reason: null, createdAt: nowIso,
        });
        tx.set(claimRevisionPath(s, id, 1), {
          schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, claimId: id, version: 1, state: "proposed", structured: c.structured,
          actor: `system:${proposed.providerMode}`, promptVersion: proposed.promptVersion, reason: null, createdAt: nowIso,
        });
      }
      tx.set(jobPath(s, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: nowIso, providerMode: proposed.providerMode });
      await appendAuditEvent(tx, s, { actorId: null, action: "claims.proposed", entityId: claim.evidenceId, metadata: { count: proposed.claims.length, providerMode: proposed.providerMode, promptVersion: proposed.promptVersion } }, nowIso);
      return "succeeded";
    }
    const f = failure ?? { code: "unknown", retryable: false };
    if (f.retryable && claim.attempt < MAX_ATTEMPTS) { tx.set(jobPath(s, jobKey), { ...job, status: "queued", errorCode: f.code }); return "requeued"; }
    tx.set(jobPath(s, jobKey), { ...job, status: "failed", errorCode: f.code, finishedAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: null, action: "claims.proposal_failed", entityId: claim.evidenceId, metadata: { errorCode: f.code } }, nowIso);
    return "failed";
  });
}

const toClaim = (id: string, d: Record<string, unknown>): Claim => ({
  id, evidenceId: String(d["evidenceId"]), revisionId: String(d["revisionId"]), state: d["state"] as Claim["state"], version: Number(d["version"]),
  proposition: String(d["proposition"]), quote: String(d["quote"]), span: d["span"] as Claim["span"], structured: d["structured"] as StructuredClaim,
  decidedBy: (d["decidedBy"] as string | null) ?? null, reason: (d["reason"] as string | null) ?? null,
});

/** Claims for the project, optionally one evidence item. Callers enforce analyst+ (contributors cannot list claims). */
export async function listClaims(store: DocStore, s: Scope, evidenceId?: string): Promise<ClaimListResponse> {
  const rows = await store.list(claimsCollection(s), { ...(evidenceId ? { whereEq: ["evidenceId", evidenceId] as [string, string] } : {}), orderBy: "evidenceId", limit: 500 });
  const items = rows.filter((r) => { try { assertSameScope(s, r.data); return true; } catch { return false; } }).map((r) => toClaim(r.id, r.data));
  return { items };
}

export type ReviewInput = { decision: "confirmed" | "rejected"; corrected?: StructuredClaim | undefined; reason?: string | undefined; expectedVersion: number };
export type ClaimResult<T> =
  | { ok: true; body: T }
  | { ok: false; status: 404 | 409 | 422; code: "not_found" | "conflict" | "unprocessable"; message: string };

const sameStructured = (a: StructuredClaim, b: StructuredClaim) => a.locationCode === b.locationCode && a.eventType === b.eventType && a.eventTime === b.eventTime;

/**
 * Human decision on a proposed claim. Each decision appends an immutable claim revision and bumps the version; a
 * stale expectedVersion is a 409 so two reviewers cannot silently overwrite each other. Confirming means the
 * extraction and the location/event/time mapping are accepted, NOT that the report is true or authentic.
 */
export async function reviewClaim(deps: EvidenceDeps, s: Scope, actor: string, claimId: string, input: ReviewInput): Promise<ClaimResult<Claim>> {
  return deps.store.runTx(async (tx): Promise<ClaimResult<Claim>> => {
    const c = await tx.get(claimPath(s, claimId));
    if (!c) return { ok: false, status: 404, code: "not_found", message: "Claim not found" };
    try { assertSameScope(s, c); } catch { return { ok: false, status: 404, code: "not_found", message: "Claim not found" }; }
    if (c["version"] !== input.expectedVersion) return { ok: false, status: 409, code: "conflict", message: "Claim changed since you loaded it; reload and review again" };
    if (c["state"] === "superseded") return { ok: false, status: 409, code: "conflict", message: "Claim belongs to a superseded text revision" };
    const ev = await tx.get(evidencePath(s, String(c["evidenceId"])));
    if (!ev || ev["eligibility"] !== "active" || ev["currentRevisionId"] !== c["revisionId"]) return { ok: false, status: 409, code: "conflict", message: "Evidence is no longer active or its text was revised" };

    const current = c["structured"] as StructuredClaim;
    const reason = input.reason?.trim() ?? "";
    let structured = current;
    if (input.decision === "rejected") {
      if (!reason) return { ok: false, status: 422, code: "unprocessable", message: "A reason is required to reject a claim" };
    } else {
      structured = input.corrected ?? current;
      if (!structured.locationCode || !structured.eventType || !structured.eventTime) return { ok: false, status: 422, code: "unprocessable", message: "Location, event type and event time are required to confirm a claim" };
      if (input.corrected && !sameStructured(current, input.corrected) && !reason) return { ok: false, status: 422, code: "unprocessable", message: "A reason is required when correcting fields" };
    }
    const version = Number(c["version"]) + 1;
    const state = input.decision === "confirmed" ? "accepted" : "rejected";
    const nowIso = deps.now().toISOString();
    const updated = { ...c, state, version, structured, decidedBy: actor, reason: reason || null, decidedAt: nowIso };
    tx.set(claimPath(s, claimId), updated);
    tx.set(claimRevisionPath(s, claimId, version), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, claimId, version, state, structured, actor, reason: reason || null,
      previousStructured: current, createdAt: nowIso,
    });
    await appendAuditEvent(tx, s, { actorId: actor, action: "claim.reviewed", entityId: claimId, metadata: { decision: input.decision, version, corrected: !sameStructured(current, structured) } }, nowIso);
    return { ok: true, body: toClaim(claimId, updated) };
  });
}

export type RevisionInput = { correctedText: string; reason: string; expectedVersion: number };
export type RevisionResult =
  | { ok: true; body: { revisionId: string; sequence: number; supersededClaims: number } }
  | { ok: false; status: 404 | 409 | 422; code: "not_found" | "conflict" | "unprocessable"; message: string };

/**
 * Extraction correction (e.g. OCR fix): appends a NEW text revision, leaves earlier revisions intact, supersedes claims
 * made on the old text (their coverage contribution ends), and queues claim proposal for the new text.
 */
export async function reviseEvidence(deps: EvidenceDeps, s: Scope, actor: string, evidenceId: string, input: RevisionInput): Promise<RevisionResult> {
  const bytes = new TextEncoder().encode(input.correctedText);
  const d = decodeText(bytes);
  if (!d.ok) return { ok: false, status: 422, code: "unprocessable", message: "Corrected text is not acceptable: " + d.code };
  const old = await listClaims(deps.store, s, evidenceId); // read outside the transaction; see coverage note below
  return deps.store.runTx(async (tx): Promise<RevisionResult> => {
    const ev = await tx.get(evidencePath(s, evidenceId));
    if (!ev) return { ok: false, status: 404, code: "not_found", message: "Evidence not found" };
    try { assertSameScope(s, ev); } catch { return { ok: false, status: 404, code: "not_found", message: "Evidence not found" }; }
    if (ev["version"] !== input.expectedVersion) return { ok: false, status: 409, code: "conflict", message: "Evidence changed since you loaded it; reload and try again" };
    if (ev["eligibility"] !== "active" || ev["status"] !== "ready" || typeof ev["currentRevisionId"] !== "string") return { ok: false, status: 409, code: "conflict", message: "Only active evidence with extracted text can be revised" };
    const sequence = (typeof ev["revisionSeq"] === "number" ? ev["revisionSeq"] : 1) + 1;
    const revisionId = `${evidenceId}_r${sequence}`;
    const nowIso = deps.now().toISOString();
    tx.set(revisionPath(s, revisionId), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId, sequence, text: d.text, textSha256: sha256Hex(d.text),
      createdBy: actor, reason: input.reason, createdAt: nowIso, extractionStatus: "corrected", previousRevisionId: ev["currentRevisionId"],
    });
    tx.set(evidencePath(s, evidenceId), { ...ev, currentRevisionId: revisionId, revisionSeq: sequence, version: Number(ev["version"]) + 1 });
    let superseded = 0;
    for (const c of old.items) {
      if (c.state === "superseded") continue;
      const version = c.version + 1;
      const raw = await tx.get(claimPath(s, c.id));
      if (!raw || raw["state"] === "superseded") continue;
      tx.set(claimPath(s, c.id), { ...raw, state: "superseded", version });
      tx.set(claimRevisionPath(s, c.id, version), {
        schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, claimId: c.id, version, state: "superseded", structured: raw["structured"], actor,
        reason: "text revised: " + input.reason, createdAt: nowIso,
      });
      superseded++;
    }
    await enqueueClaimsJob(tx, s, evidenceId, revisionId, String(ev["submittedBy"] ?? ""), nowIso);
    await enqueueTriageJob(tx, s, evidenceId, revisionId, String(ev["submittedBy"] ?? ""), nowIso);
    await appendAuditEvent(tx, s, { actorId: actor, action: "evidence.revised", entityId: evidenceId, metadata: { sequence, supersededClaims: superseded } }, nowIso);
    return { ok: true, body: { revisionId, sequence, supersededClaims: superseded } };
  });
}
