import { TriageReviewBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { listTriage, reviewTriage } from "../services/triage.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseJson(raw: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)) }; } catch { return { ok: false }; }
}

/** GET .../triage (analyst+): AI suggestions awaiting a person, decided items, and a summary with small counts hidden. */
export async function getTriage(deps: Deps, auth: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  return { status: 200, body: await listTriage(deps.evidence.store, a.scope) };
}

/** POST .../triage/{evidenceId}/review (reviewer+). expectedVersion is required (428 without it). */
export async function postTriageReview(deps: Deps, auth: string | undefined, orgId: string, projectId: string, evidenceId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(evidenceId)) return err(404, "not_found", "Triage item not found");
  const j = parseJson(raw);
  if (!j.ok || typeof j.value !== "object" || j.value === null) return err(400, "invalid_request", "Body must be JSON");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const body = TriageReviewBodySchema.safeParse(j.value);
  if (!body.success) return err(400, "invalid_request", "Invalid review");
  const r = await reviewTriage(deps.evidence, a.scope, a.uid, evidenceId, body.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}
