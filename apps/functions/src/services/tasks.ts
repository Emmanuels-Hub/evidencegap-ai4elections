import { randomUUID } from "node:crypto";
import type { Role, Task, TaskListResponse } from "@evidencegap/contracts";
import { assertSameScope, decideTaskUpdate, hasRoleAtLeast, sha256Hex, type Scope, type TaskPatch, type TaskStatus } from "@evidencegap/domain";
import { evidencePath, type EvidenceDeps } from "./evidence.js";
import { IDEMPOTENCY_KEY_RE, readIdempotency, writeIdempotency } from "./idempotency.js";
import { relationshipPath } from "./relationships.js";
import type { DocStore } from "./store.js";
import { appendAuditEvent, type Tx } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const taskPath = (s: Scope, id: string) => `${base(s)}/tasks/${id}`;
const taskEventPath = (s: Scope, id: string, v: number) => `${base(s)}/task_events/${id}_${v}`;
const memberPath = (s: Scope, uid: string) => `${base(s)}/members/${uid}`;

export type TaskError = { ok: false; status: 400 | 403 | 404 | 409 | 422; code: "idempotency_key_required" | "forbidden" | "not_found" | "conflict" | "unprocessable"; message: string };
const fail = (status: TaskError["status"], code: TaskError["code"], message: string): TaskError => ({ ok: false, status, code, message });

async function isActiveMember(tx: Tx, s: Scope, uid: string): Promise<boolean> {
  const m = await tx.get(memberPath(s, uid));
  return !!m && m["active"] === true && m["projectId"] === s.projectId && m["orgId"] === s.orgId;
}

/** Evidence links a viewer may see: analyst+ see all; a contributor only sees links to their own submissions. */
async function visibleEvidenceIds(store: DocStore, s: Scope, actor: string, role: Role, ids: string[]): Promise<string[]> {
  if (hasRoleAtLeast(role, "analyst")) return ids;
  const out: string[] = [];
  for (const id of ids) {
    const ev = await store.get(evidencePath(s, id));
    if (ev && ev["submittedBy"] === actor) out.push(id);
  }
  return out;
}

async function toTask(store: DocStore, s: Scope, actor: string, role: Role, id: string, d: Record<string, unknown>): Promise<Task> {
  return {
    id, title: String(d["title"]), description: (d["description"] as string | null) ?? null, status: d["status"] as TaskStatus, version: Number(d["version"]),
    assigneeId: (d["assigneeId"] as string | null) ?? null, dueAt: (d["dueAt"] as string | null) ?? null, resolution: (d["resolution"] as string | null) ?? null,
    evidenceIds: await visibleEvidenceIds(store, s, actor, role, (d["evidenceIds"] as string[]) ?? []),
    relationshipId: (d["relationshipId"] as string | null) ?? null, createdBy: String(d["createdBy"]), createdAt: String(d["createdAt"]),
  };
}

export interface CreateTaskInput { title: string; description?: string | undefined; assigneeId?: string | undefined; dueAt?: string | undefined; evidenceIds?: string[] | undefined; relationshipId?: string | undefined }

/** Create a verification task (analyst+; enforced by the handler). Assignee must be an active member of THIS project. */
export async function createTask(deps: EvidenceDeps, s: Scope, actor: string, role: Role, input: CreateTaskInput, idempotencyKey: string | undefined): Promise<{ ok: true; status: 201; body: Task } | TaskError> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return fail(400, "idempotency_key_required", "Idempotency-Key header (8-128 chars) is required");
  const now = deps.now();
  const nowIso = now.toISOString();
  const id = (deps.newId ?? randomUUID)();
  const hash = sha256Hex(JSON.stringify([input.title, input.description ?? null, input.assigneeId ?? null, input.dueAt ?? null, [...(input.evidenceIds ?? [])].sort(), input.relationshipId ?? null]));
  const result = await deps.store.runTx(async (tx): Promise<{ ok: true; doc: Record<string, unknown>; id: string } | TaskError | { replay: string }> => {
    const idem = await readIdempotency(tx, s, actor, "POST tasks", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return fail(409, "conflict", "Idempotency-Key reused with a different request");
    if (idem?.kind === "replay") return { replay: String((idem.response as { taskId: string }).taskId) };
    if (input.assigneeId && !(await isActiveMember(tx, s, input.assigneeId))) return fail(422, "unprocessable", "Assignee must be an active member of this project");
    for (const eid of input.evidenceIds ?? []) {
      const ev = await tx.get(evidencePath(s, eid));
      try { assertSameScope(s, ev); } catch { return fail(422, "unprocessable", "A linked evidence item was not found in this project"); }
    }
    if (input.relationshipId) {
      const rel = await tx.get(relationshipPath(s, input.relationshipId));
      try { assertSameScope(s, rel); } catch { return fail(422, "unprocessable", "The linked relationship was not found in this project"); }
    }
    const doc = {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, title: input.title, description: input.description ?? null, status: "open", version: 1,
      assigneeId: input.assigneeId ?? null, dueAt: input.dueAt ?? null, resolution: null, evidenceIds: input.evidenceIds ?? [],
      relationshipId: input.relationshipId ?? null, createdBy: actor, createdAt: nowIso,
    };
    tx.set(taskPath(s, id), doc);
    tx.set(taskEventPath(s, id, 1), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, taskId: id, version: 1, from: null, to: "open", actor, reason: null, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "task.created", entityId: id, metadata: { assigned: !!input.assigneeId } }, nowIso);
    writeIdempotency(tx, s, actor, "POST tasks", idempotencyKey, hash, { taskId: id }, now.getTime());
    return { ok: true, doc, id };
  });
  if ("replay" in result) {
    const d = await deps.store.get(taskPath(s, result.replay));
    return d ? { ok: true, status: 201, body: await toTask(deps.store, s, actor, role, result.replay, d) } : fail(404, "not_found", "Task not found");
  }
  if (!result.ok) return result;
  return { ok: true, status: 201, body: await toTask(deps.store, s, actor, role, result.id, result.doc) };
}

/** analyst+ see every task; contributors see only tasks assigned to them. */
export async function listTasks(store: DocStore, s: Scope, actor: string, role: Role, f: { status?: string | undefined; mine?: boolean | undefined } = {}): Promise<TaskListResponse> {
  const analyst = hasRoleAtLeast(role, "analyst");
  const rows = await store.list(`${base(s)}/tasks`, { ...(analyst ? {} : { whereEq: ["assigneeId", actor] as [string, string] }), orderBy: "createdAt", limit: 200 });
  const items: Task[] = [];
  for (const r of rows) {
    try { assertSameScope(s, r.data); } catch { continue; }
    if (!analyst && r.data["assigneeId"] !== actor) continue;
    if (f.mine && r.data["assigneeId"] !== actor) continue;
    if (f.status && r.data["status"] !== f.status) continue;
    items.push(await toTask(store, s, actor, role, r.id, r.data));
  }
  return { items };
}

export async function getTask(store: DocStore, s: Scope, actor: string, role: Role, id: string): Promise<Task | null> {
  const d = await store.get(taskPath(s, id));
  if (!d) return null;
  try { assertSameScope(s, d); } catch { return null; }
  if (!hasRoleAtLeast(role, "analyst") && d["assigneeId"] !== actor) return null;
  return toTask(store, s, actor, role, id, d);
}

export interface UpdateTaskInput extends TaskPatch { expectedVersion: number }

/** Task update through the pure state machine in the domain package. Stale expectedVersion is 409. */
export async function updateTask(deps: EvidenceDeps, s: Scope, actor: string, role: Role, id: string, input: UpdateTaskInput): Promise<{ ok: true; body: Task } | TaskError> {
  const analyst = hasRoleAtLeast(role, "analyst");
  const result = await deps.store.runTx(async (tx): Promise<{ ok: true; doc: Record<string, unknown> } | TaskError> => {
    const t = await tx.get(taskPath(s, id));
    try { assertSameScope(s, t); } catch { return fail(404, "not_found", "Task not found"); }
    if (!t) return fail(404, "not_found", "Task not found");
    if (!analyst && t["assigneeId"] !== actor) return fail(404, "not_found", "Task not found");
    if (t["version"] !== input.expectedVersion) return fail(409, "conflict", "Task changed since you loaded it; reload and try again");

    const existing = (t["evidenceIds"] as string[]) ?? [];
    let evidenceIds = existing;
    if (input.evidenceIds) {
      for (const eid of input.evidenceIds) {
        const ev = await tx.get(evidencePath(s, eid));
        try { assertSameScope(s, ev); } catch { return fail(422, "unprocessable", "A linked evidence item was not found in this project"); }
        if (!analyst && ev!["submittedBy"] !== actor) return fail(422, "unprocessable", "You can only link evidence you submitted");
      }
      // Analysts replace the list; a contributor can only add to it (they cannot see, so cannot remove, others' links).
      evidenceIds = analyst ? input.evidenceIds : [...new Set([...existing, ...input.evidenceIds])];
    }
    if (input.assigneeId && input.assigneeId !== t["assigneeId"] && !(await isActiveMember(tx, s, input.assigneeId))) return fail(422, "unprocessable", "Assignee must be an active member of this project");

    const d = decideTaskUpdate({
      role, actorId: actor,
      task: { status: t["status"] as TaskStatus, assigneeId: (t["assigneeId"] as string | null) ?? null, resolution: (t["resolution"] as string | null) ?? null, evidenceIds: existing },
      patch: { status: input.status, resolution: input.resolution, assigneeId: input.assigneeId, reason: input.reason, claimsNewObservation: input.claimsNewObservation, evidenceIds: input.evidenceIds ? evidenceIds : undefined },
    });
    if (!d.ok) return fail(d.httpStatus, d.httpStatus === 403 ? "forbidden" : d.httpStatus === 409 ? "conflict" : "unprocessable", d.message);

    const version = Number(t["version"]) + 1;
    const nowIso = deps.now().toISOString();
    const doc = { ...t, status: d.status, resolution: d.resolution, assigneeId: d.assigneeId, evidenceIds: d.evidenceIds, version, updatedAt: nowIso };
    tx.set(taskPath(s, id), doc);
    tx.set(taskEventPath(s, id, version), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, taskId: id, version, from: t["status"], to: d.status, actor, reason: d.reason,
      reassignedTo: d.assigneeId !== t["assigneeId"] ? d.assigneeId : null, createdAt: nowIso,
    });
    await appendAuditEvent(tx, s, { actorId: actor, action: "task.updated", entityId: id, metadata: { from: String(t["status"]), to: d.status, version } }, nowIso);
    return { ok: true, doc };
  });
  if (!result.ok) return result;
  return { ok: true, body: await toTask(deps.store, s, actor, role, id, result.doc) };
}
