import { EligibilityChangeBodySchema, RelationshipReviewBodySchema, TaskCreateBodySchema, TaskPatchBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { setEligibility } from "../services/eligibility.js";
import { listRelationships, requestAnalysis, reviewRelationship } from "../services/relationships.js";
import { createTask, getTask, listTasks, updateTask } from "../services/tasks.js";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const HEX_RE = /^[a-f0-9]{32}$/;
const KINDS = new Set(["possible_duplicate", "shared_origin", "possible_contradiction", "corroborates"]);
const REL_STATES = new Set(["proposed", "accepted", "rejected"]);
const TASK_STATES = new Set(["open", "in_progress", "resolution_pending", "resolved", "cancelled"]);

function parseJson(raw: Uint8Array): { ok: true; value: Record<string, unknown> } | { ok: false } {
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false };
  } catch { return { ok: false }; }
}

/** POST .../relationships/analyse (analyst+): queue a deterministic analysis run → 202 {jobId}. */
export async function postAnalyse(deps: Deps, auth: string | undefined, orgId: string, projectId: string, idempotencyKey: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  const r = await requestAnalysis(deps.evidence, a.scope, a.uid, idempotencyKey);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** GET .../relationships?kind=&state= (analyst+). */
export async function getRelationships(deps: Deps, auth: string | undefined, orgId: string, projectId: string, q: { kind?: string | undefined; state?: string | undefined }): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  if (q.kind !== undefined && !KINDS.has(q.kind)) return err(400, "invalid_request", "Invalid kind");
  if (q.state !== undefined && !REL_STATES.has(q.state)) return err(400, "invalid_request", "Invalid state");
  return { status: 200, body: await listRelationships(deps.evidence.store, a.scope, q) };
}

/** POST .../relationships/{rid}/review (reviewer+). expectedVersion required (428). */
export async function postRelationshipReview(deps: Deps, auth: string | undefined, orgId: string, projectId: string, rid: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!HEX_RE.test(rid)) return err(404, "not_found", "Relationship not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = RelationshipReviewBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "Invalid review");
  const r = await reviewRelationship(deps.evidence, a.scope, a.uid, rid, b.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}

/** POST .../tasks (analyst+, Idempotency-Key required). */
export async function postTask(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array, idempotencyKey: string | undefined): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const b = j.ok ? TaskCreateBodySchema.safeParse(j.value) : null;
  if (!b?.success) return err(400, "invalid_request", "Invalid task");
  const r = await createTask(deps.evidence, a.scope, a.uid, a.role, b.data, idempotencyKey);
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** GET .../tasks?status=&mine=true (any member; contributors only see tasks assigned to them). */
export async function getTasks(deps: Deps, auth: string | undefined, orgId: string, projectId: string, q: { status?: string | undefined; mine?: string | undefined }): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (q.status !== undefined && !TASK_STATES.has(q.status)) return err(400, "invalid_request", "Invalid status");
  return { status: 200, body: await listTasks(deps.evidence.store, a.scope, a.uid, a.role, { status: q.status, mine: q.mine === "true" }) };
}

export async function getTaskHandler(deps: Deps, auth: string | undefined, orgId: string, projectId: string, tid: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(tid)) return err(404, "not_found", "Task not found");
  const t = await getTask(deps.evidence.store, a.scope, a.uid, a.role, tid);
  return t ? { status: 200, body: t } : err(404, "not_found", "Task not found");
}

/** PATCH .../tasks/{tid} (any member, but contributors only on their own assigned task and restricted fields). */
export async function patchTask(deps: Deps, auth: string | undefined, orgId: string, projectId: string, tid: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(tid)) return err(404, "not_found", "Task not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = TaskPatchBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "Invalid task update");
  const r = await updateTask(deps.evidence, a.scope, a.uid, a.role, tid, b.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}

/** POST .../evidence/{eid}/eligibility (reviewer+): exclude, restore or withdraw with a reason. */
export async function postEligibility(deps: Deps, auth: string | undefined, orgId: string, projectId: string, evidenceId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  if (!ID_RE.test(evidenceId)) return err(404, "not_found", "Evidence not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = EligibilityChangeBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "A valid eligibility and reason are required");
  const r = await setEligibility(deps.evidence, a.scope, a.uid, evidenceId, b.data);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}
