import { DeletionRequestBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { listDeletions, requestDeletion } from "../services/deletion.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseJson(raw: Uint8Array): { ok: true; value: Record<string, unknown> } | { ok: false } {
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false };
  } catch { return { ok: false }; }
}

/** DELETE .../evidence/{eid} (admin): permanent deletion. Needs a reason, the current version and a typed confirmation. */
export async function deleteEvidence(deps: Deps, auth: string | undefined, orgId: string, projectId: string, evidenceId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(evidenceId)) return err(404, "not_found", "Evidence not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = DeletionRequestBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "A reason, expectedVersion and confirmation are required");
  const r = await requestDeletion(deps.evidence, a.scope, a.uid, evidenceId, b.data);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** GET .../deletions (admin): the deletion records and their progress. */
export async function getDeletions(deps: Deps, auth: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  return { status: 200, body: { items: await listDeletions(deps.evidence.store, a.scope) } };
}
