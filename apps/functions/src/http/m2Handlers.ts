import {
  ClaimReviewBodySchema, PlanBodySchema, PlanCommitBodySchema, PlanExclusionBodySchema, RevisionBodySchema,
} from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { listClaims, reviewClaim, reviseEvidence } from "../services/claims.js";
import { getCoverage } from "../services/coverageQuery.js";
import { commitPlan, excludeSlots, previewPlan } from "../services/plans.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const EVENT_RE = /^[a-z][a-z0-9_]{0,31}$/;

function parseJson(raw: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) }; } catch { return { ok: false }; }
}

/** POST .../plans/preview (admin): validates only, stores nothing. */
export async function postPlanPreview(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const body = j.ok ? PlanBodySchema.safeParse(j.value) : null;
  if (!body?.success) return err(400, "invalid_request", "Body must be {slots: [...]} or {csv: \"...\"}");
  const { slots: _slots, ...result } = previewPlan(body.data);
  return { status: 200, body: result };
}

/** POST .../plans (admin): commits a new immutable plan version. Idempotency-Key required. */
export async function postPlan(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array, idempotencyKey: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const body = j.ok ? PlanCommitBodySchema.safeParse(j.value) : null;
  if (!body?.success) return err(400, "invalid_request", "Body must be {slots|csv, reason}");
  const { reason, ...plan } = body.data as { reason: string } & ({ slots: unknown[] } | { csv: string });
  const r = await commitPlan(deps.evidence, a.scope, a.uid, plan, reason, idempotencyKey);
  if (r.ok) return { status: r.status, body: r.body };
  return r.errors ? { status: r.status, body: { error: { code: r.code, message: r.message }, errors: r.errors } } : err(r.status, r.code, r.message);
}

/** POST .../plans/exclusions (admin): marks slots not applicable in a NEW plan version, reason required. */
export async function postPlanExclusions(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array, idempotencyKey: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const body = j.ok ? PlanExclusionBodySchema.safeParse(j.value) : null;
  if (!body?.success) return err(400, "invalid_request", "Body must be {slotKeys: [...], reason}");
  const r = await excludeSlots(deps.evidence, a.scope, a.uid, body.data.slotKeys, body.data.reason, idempotencyKey);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** GET .../coverage?eventType= (analyst+). */
export async function getCoverageHandler(deps: Deps, auth: string | undefined, orgId: string, projectId: string, q: { eventType?: string | undefined }): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (q.eventType !== undefined && !EVENT_RE.test(q.eventType)) return err(400, "invalid_request", "Invalid eventType");
  return { status: 200, body: await getCoverage(deps.evidence.store, a.scope, q.eventType !== undefined ? { eventType: q.eventType } : {}) };
}

/** GET .../claims?evidenceId= (analyst+). */
export async function getClaims(deps: Deps, auth: string | undefined, orgId: string, projectId: string, q: { evidenceId?: string | undefined }): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (q.evidenceId !== undefined && !ID_RE.test(q.evidenceId)) return err(400, "invalid_request", "Invalid evidenceId");
  return { status: 200, body: await listClaims(deps.evidence.store, a.scope, q.evidenceId) };
}

/** POST .../claims/{cid}/review (reviewer+). expectedVersion is required (428 without it). */
export async function postClaimReview(deps: Deps, auth: string | undefined, orgId: string, projectId: string, claimId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(claimId)) return err(404, "not_found", "Claim not found");
  const j = parseJson(raw);
  if (!j.ok || typeof j.value !== "object" || j.value === null) return err(400, "invalid_request", "Body must be JSON");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const body = ClaimReviewBodySchema.safeParse(j.value);
  if (!body.success) return err(400, "invalid_request", "Invalid review");
  const r = await reviewClaim(deps.evidence, a.scope, a.uid, claimId, body.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}

/** POST .../evidence/{eid}/revisions (analyst+): corrected text becomes a new revision. */
export async function postEvidenceRevision(deps: Deps, auth: string | undefined, orgId: string, projectId: string, evidenceId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(evidenceId)) return err(404, "not_found", "Evidence not found");
  const j = parseJson(raw);
  if (!j.ok || typeof j.value !== "object" || j.value === null) return err(400, "invalid_request", "Body must be JSON");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const body = RevisionBodySchema.safeParse(j.value);
  if (!body.success) return err(400, "invalid_request", "Invalid revision");
  const r = await reviseEvidence(deps.evidence, a.scope, a.uid, evidenceId, body.data);
  return r.ok ? { status: 201, body: r.body } : err(r.status, r.code, r.message);
}
