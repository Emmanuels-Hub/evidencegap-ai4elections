import { ExportCreateBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { downloadExport, getExport, listExports, requestExport } from "../services/exports.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseJson(raw: Uint8Array): { ok: true; value: Record<string, unknown> } | { ok: false } {
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false };
  } catch { return { ok: false }; }
}

/** POST .../exports (reviewer+, Idempotency-Key): checks the current decision and freshness, then queues the build. */
export async function postExport(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array, key: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion (the decision version) is required");
  const b = ExportCreateBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "assessmentId, format (markdown or json) and expectedVersion are required");
  const r = await requestExport(deps.evidence, a.scope, a.uid, b.data, key);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** GET .../exports?assessmentId= (reviewer+). Each item is re-validated against its source before it is returned. */
export async function getExports(deps: Deps, auth: string | undefined, orgId: string, projectId: string, q: { assessmentId?: string | undefined }): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (q.assessmentId !== undefined && !ID_RE.test(q.assessmentId)) return err(400, "invalid_request", "Invalid assessmentId");
  return { status: 200, body: { items: await listExports(deps.evidence, a.scope, q.assessmentId) } };
}

export async function getExportHandler(deps: Deps, auth: string | undefined, orgId: string, projectId: string, xid: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(xid)) return err(404, "not_found", "Export not found");
  const x = await getExport(deps.evidence, a.scope, xid);
  return x ? { status: 200, body: x } : err(404, "not_found", "Export not found");
}

/** GET .../exports/{xid}/download (reviewer+): the source is re-validated on EVERY download and the access is audited. */
export async function getExportDownload(deps: Deps, auth: string | undefined, orgId: string, projectId: string, xid: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(xid)) return err(404, "not_found", "Export not found");
  const r = await downloadExport(deps.evidence, a.scope, a.uid, xid);
  if (!r.ok) return err(r.status, r.code, r.message);
  return { status: 200, body: {}, file: { bytes: r.bytes, contentType: r.contentType, filename: r.filename } };
}
