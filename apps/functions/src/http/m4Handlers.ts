import { AssessBodySchema, AssessmentReviewBodySchema, ConclusionCreateBodySchema, ConclusionPatchBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { createConclusion, getAssessment, getConclusion, listAssessments, listConclusions, patchConclusion, requestAssessment, reviewAssessment } from "../services/conclusions.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseJson(raw: Uint8Array): { ok: true; value: Record<string, unknown> } | { ok: false } {
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false };
  } catch { return { ok: false }; }
}

/** POST .../conclusions (analyst+, Idempotency-Key required). */
export async function postConclusion(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array, key: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const b = j.ok ? ConclusionCreateBodySchema.safeParse(j.value) : null;
  if (!b?.success) return err(400, "invalid_request", "Invalid conclusion: title, draftText and a scope with referenceDate and utcOffset are required");
  const r = await createConclusion(deps.evidence, a.scope, a.uid, b.data, key);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

export async function getConclusions(deps: Deps, auth: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  return { status: 200, body: { items: await listConclusions(deps.evidence.store, a.scope) } };
}

export async function getConclusionHandler(deps: Deps, auth: string | undefined, orgId: string, projectId: string, cid: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(cid)) return err(404, "not_found", "Conclusion not found");
  const c = await getConclusion(deps.evidence.store, a.scope, cid);
  return c ? { status: 200, body: c } : err(404, "not_found", "Conclusion not found");
}

/** PATCH .../conclusions/{cid} (analyst+): creates a new conclusion version. expectedVersion required (428). */
export async function patchConclusionHandler(deps: Deps, auth: string | undefined, orgId: string, projectId: string, cid: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(cid)) return err(404, "not_found", "Conclusion not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = ConclusionPatchBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "Invalid conclusion update");
  const r = await patchConclusion(deps.evidence, a.scope, a.uid, cid, b.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}

/** POST .../conclusions/{cid}/assess (analyst+): freeze a snapshot and queue the run → 202. */
export async function postAssess(deps: Deps, auth: string | undefined, orgId: string, projectId: string, cid: string, raw: Uint8Array, key: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(cid)) return err(404, "not_found", "Conclusion not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = AssessBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "Invalid request");
  const r = await requestAssessment(deps.evidence, a.scope, a.uid, cid, b.data.expectedVersion, key);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

export async function getConclusionAssessments(deps: Deps, auth: string | undefined, orgId: string, projectId: string, cid: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(cid)) return err(404, "not_found", "Conclusion not found");
  return { status: 200, body: { items: await listAssessments(deps.evidence.store, a.scope, cid) } };
}

export async function getAssessmentHandler(deps: Deps, auth: string | undefined, orgId: string, projectId: string, aid: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(aid)) return err(404, "not_found", "Assessment not found");
  const r = await getAssessment(deps.evidence.store, a.scope, aid);
  return r ? { status: 200, body: r } : err(404, "not_found", "Assessment not found");
}

/** POST .../assessments/{aid}/review (reviewer+). expectedVersion required (428). */
export async function postAssessmentReview(deps: Deps, auth: string | undefined, orgId: string, projectId: string, aid: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(aid)) return err(404, "not_found", "Assessment not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = AssessmentReviewBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "Invalid review");
  const r = await reviewAssessment(deps.evidence, a.scope, a.uid, aid, b.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}
