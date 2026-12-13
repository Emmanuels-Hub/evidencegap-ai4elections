import { SubmitMetaSchema, SubmitTextBodySchema, type SubmitMeta } from "@evidencegap/contracts";
import { MAX_UPLOAD_BYTES } from "@evidencegap/domain";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { submitEvidence } from "../services/evidence.js";
import { getEvidenceDetail, getJobForActor, listEvidence } from "../services/evidenceQueries.js";
import { retryJob } from "../services/jobs.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface SubmitRequest {
  contentType: string | undefined;
  idempotencyKey: string | undefined;
  rawBody: Uint8Array;
  /** Source metadata for non-JSON (file) uploads, taken from X-Source-* headers. */
  headers: { pseudonym?: string | undefined; originKind?: string | undefined; eventTime?: string | undefined };
}

/** POST .../evidence (contributor+). JSON {text, pseudonym, originKind} for text; raw bytes + headers for files. */
export async function postEvidence(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, req: SubmitRequest): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (req.rawBody.length > MAX_UPLOAD_BYTES) return err(413, "payload_too_large", "File too large");

  const ctype = (req.contentType ?? "").split(";")[0]!.trim().toLowerCase();
  let bytes: Uint8Array;
  let declaredType: string;
  let meta: SubmitMeta;
  if (ctype === "application/json") {
    let json: unknown;
    try { json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(req.rawBody)); } catch { return err(400, "invalid_request", "Body is not valid JSON"); }
    const parsed = SubmitTextBodySchema.safeParse(json);
    if (!parsed.success) return err(400, "invalid_request", "Invalid text submission");
    const { text, ...m } = parsed.data;
    bytes = new TextEncoder().encode(text);
    declaredType = "text/plain";
    meta = m;
  } else {
    const m = SubmitMetaSchema.safeParse({ pseudonym: req.headers.pseudonym, originKind: req.headers.originKind, eventTime: req.headers.eventTime ?? null });
    if (!m.success) return err(400, "invalid_request", "X-Source-Pseudonym and X-Origin-Kind headers are required");
    bytes = req.rawBody;
    declaredType = ctype;
    meta = m.data;
  }

  const r = await submitEvidence(deps.evidence, a.scope, {
    actorId: a.uid, idempotencyKey: req.idempotencyKey, declaredType, bytes, meta, route: "POST evidence",
  });
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** GET .../evidence?limit=&cursor= (any member; contributors see only their own submissions). */
export async function getEvidenceList(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, q: { limit?: string | undefined; cursor?: string | undefined }): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  let limit = 25;
  if (q.limit !== undefined) {
    limit = Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return err(400, "invalid_request", "limit must be 1-100");
  }
  const r = await listEvidence(deps.evidence.store, a.scope, a.uid, a.role, { limit, cursor: q.cursor });
  if (r === "bad_cursor") return err(400, "invalid_request", "Invalid cursor");
  return { status: 200, body: r };
}

export async function getEvidence(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, evidenceId: string): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(evidenceId)) return err(404, "not_found", "Evidence not found");
  const d = await getEvidenceDetail(deps.evidence.store, a.scope, a.uid, a.role, evidenceId);
  return d ? { status: 200, body: d } : err(404, "not_found", "Evidence not found");
}

export async function getJob(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, jobId: string): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(jobId)) return err(404, "not_found", "Job not found");
  const j = await getJobForActor(deps.evidence.store, a.scope, a.uid, a.role, jobId);
  return j ? { status: 200, body: j } : err(404, "not_found", "Job not found");
}

export async function postJobRetry(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, jobId: string): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(jobId)) return err(404, "not_found", "Job not found");
  const r = await retryJob(deps.evidence, a.scope, a.uid, a.role, jobId);
  if (r === "not_found") return err(404, "not_found", "Job not found");
  if (r === "not_failed") return err(409, "conflict", "Only failed jobs can be retried");
  return { status: 202, body: { jobId, status: "queued" } };
}
