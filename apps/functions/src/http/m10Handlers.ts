import { ComplaintCreateBodySchema, ComplaintUpdateBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { createComplaint, listComplaints, updateComplaint } from "../services/complaints.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseJson(raw: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) }; } catch { return { ok: false }; }
}

/** GET .../complaints (any member): reviewers and admins see the queue, everyone else only their own reports. */
export async function getComplaints(deps: Deps, auth: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  return { status: 200, body: await listComplaints(deps.evidence, a.scope, a.uid, a.role) };
}

/** POST .../complaints (any member). Idempotency-Key required. */
export async function postComplaint(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array, idempotencyKey: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const body = j.ok ? ComplaintCreateBodySchema.safeParse(j.value) : null;
  if (!body?.success) return err(400, "invalid_request", "kind and a message of 1 to 1000 characters are required");
  const r = await createComplaint(deps.evidence, a.scope, a.uid, body.data, idempotencyKey);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** PATCH .../complaints/{id} (reviewer+). expectedVersion is required (428 without it). */
export async function patchComplaint(deps: Deps, auth: string | undefined, orgId: string, projectId: string, id: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(id)) return err(404, "not_found", "Problem report not found");
  const j = parseJson(raw);
  if (!j.ok || typeof j.value !== "object" || j.value === null) return err(400, "invalid_request", "Body must be JSON");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const body = ComplaintUpdateBodySchema.safeParse(j.value);
  if (!body.success) return err(400, "invalid_request", "Invalid update");
  const r = await updateComplaint(deps.evidence, a.scope, a.uid, id, body.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}
