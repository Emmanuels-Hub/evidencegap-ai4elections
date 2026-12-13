import { randomUUID } from "node:crypto";
import type { Complaint, ComplaintListResponse, Role } from "@evidencegap/contracts";
import { assertSameScope, hasRoleAtLeast, sha256Hex, type Scope } from "@evidencegap/domain";
import type { EvidenceDeps } from "./evidence.js";
import { IDEMPOTENCY_KEY_RE, readIdempotency, writeIdempotency } from "./idempotency.js";
import { appendAuditEvent } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const complaintPath = (s: Scope, id: string) => `${base(s)}/complaints/${id}`;
export const complaintRevisionPath = (s: Scope, id: string, v: number) => `${base(s)}/complaint_revisions/${id}_${v}`;
/** Person who can read the complaints queue and answer them. */
export const COMPLAINT_OWNER_ROLE = "reviewer" as const;
const MAX_OPEN_PER_PERSON = 20;

export type CError = { ok: false; status: 400 | 404 | 409 | 422 | 429; code: "idempotency_key_required" | "not_found" | "conflict" | "unprocessable" | "rate_limited"; message: string };
type Created = { id: string };

const fail = (status: CError["status"], code: CError["code"], message: string): CError => ({ ok: false, status, code, message });

const toView = (id: string, d: Record<string, unknown>, uid: string): Complaint => ({
  id, kind: d["kind"] as Complaint["kind"], state: d["state"] as Complaint["state"], version: Number(d["version"]),
  message: String(d["message"] ?? ""), subjectType: (d["subjectType"] as Complaint["subjectType"]) ?? null, subjectId: (d["subjectId"] as string | null) ?? null,
  createdAt: String(d["createdAt"]), mine: d["createdBy"] === uid, ownerRole: COMPLAINT_OWNER_ROLE,
  handledBy: (d["handledBy"] as string | null) ?? null, decisionReason: (d["decisionReason"] as string | null) ?? null, decidedAt: (d["decidedAt"] as string | null) ?? null,
});

/**
 * Any signed-in project member can say that a result is wrong, harmful, private or badly translated. The report goes to the
 * reviewer role. The audit trail records that a complaint was filed and what happened to it, never its text.
 */
export async function createComplaint(deps: EvidenceDeps, s: Scope, actor: string, input: { kind: Complaint["kind"]; message: string; subjectType?: Complaint["subjectType"] | undefined; subjectId?: string | undefined }, idempotencyKey: string | undefined):
  Promise<{ ok: true; status: 201; body: Created } | CError> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return fail(400, "idempotency_key_required", "Idempotency-Key header (8-128 chars) is required");
  const now = deps.now();
  const nowIso = now.toISOString();
  const id = (deps.newId ?? randomUUID)();
  const hash = sha256Hex(JSON.stringify([input.kind, input.message, input.subjectType ?? null, input.subjectId ?? null]));
  const mine = await deps.store.list(`${base(s)}/complaints`, { whereEq: ["createdBy", actor], orderBy: "createdBy", limit: 100 });
  if (mine.filter((c) => c.data["state"] === "open" || c.data["state"] === "in_review").length >= MAX_OPEN_PER_PERSON) return fail(429, "rate_limited", "You already have many open problem reports. Wait for an answer before sending more.");
  return deps.store.runTx(async (tx) => {
    const idem = await readIdempotency(tx, s, actor, "POST complaints", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return fail(409, "conflict", "Idempotency-Key reused with a different report");
    if (idem?.kind === "replay") return { ok: true as const, status: 201 as const, body: idem.response as Created };
    tx.set(complaintPath(s, id), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, kind: input.kind, message: input.message, subjectType: input.subjectType ?? null, subjectId: input.subjectId ?? null,
      state: "open", version: 1, createdBy: actor, createdAt: nowIso, handledBy: null, decisionReason: null, decidedAt: null,
    });
    tx.set(complaintRevisionPath(s, id, 1), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, complaintId: id, version: 1, state: "open", actor, reason: null, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "complaint.filed", entityId: id, metadata: { kind: input.kind, subjectType: input.subjectType ?? null } }, nowIso);
    const response: Created = { id };
    writeIdempotency(tx, s, actor, "POST complaints", idempotencyKey, hash, response, now.getTime());
    return { ok: true as const, status: 201 as const, body: response };
  });
}

/** Reviewers and admins see the whole queue; everyone else sees only the reports they sent. */
export async function listComplaints(deps: EvidenceDeps, s: Scope, actor: string, role: Role): Promise<ComplaintListResponse> {
  const manage = hasRoleAtLeast(role, COMPLAINT_OWNER_ROLE);
  const rows = manage
    ? await deps.store.list(`${base(s)}/complaints`, { orderBy: "createdAt", direction: "desc", limit: 200 })
    : await deps.store.list(`${base(s)}/complaints`, { whereEq: ["createdBy", actor], orderBy: "createdBy", limit: 100 });
  const items = rows.filter((r) => { try { assertSameScope(s, r.data); return true; } catch { return false; } })
    .map((r) => toView(r.id, r.data, actor)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { items, canManage: manage };
}

/** Reviewer decision. Closed reports never change again; every step is an appended revision. */
export async function updateComplaint(deps: EvidenceDeps, s: Scope, actor: string, id: string, input: { action: "take" | "resolve" | "not_actionable"; reason?: string | undefined; expectedVersion: number }):
  Promise<{ ok: true; body: Complaint } | CError> {
  return deps.store.runTx(async (tx): Promise<{ ok: true; body: Complaint } | CError> => {
    const c = await tx.get(complaintPath(s, id));
    if (!c) return fail(404, "not_found", "Problem report not found");
    try { assertSameScope(s, c); } catch { return fail(404, "not_found", "Problem report not found"); }
    if (c["version"] !== input.expectedVersion) return fail(409, "conflict", "This report changed since you loaded it; reload and try again");
    if (c["state"] === "resolved" || c["state"] === "not_actionable") return fail(409, "conflict", "This report is already closed");
    const reason = input.reason?.trim() ?? "";
    if (input.action !== "take" && !reason) return fail(422, "unprocessable", "A reason is required to close a problem report");
    if (input.action === "take" && c["state"] !== "open") return fail(409, "conflict", "This report is already being looked at");
    const state = input.action === "take" ? "in_review" : input.action === "resolve" ? "resolved" : "not_actionable";
    const version = Number(c["version"]) + 1;
    const nowIso = deps.now().toISOString();
    const closed = state !== "in_review";
    const updated = { ...c, state, version, handledBy: actor, decisionReason: closed ? reason : null, decidedAt: closed ? nowIso : null };
    tx.set(complaintPath(s, id), updated);
    tx.set(complaintRevisionPath(s, id, version), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, complaintId: id, version, state, actor, reason: reason || null, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "complaint.updated", entityId: id, metadata: { state, version } }, nowIso);
    return { ok: true, body: toView(id, updated, actor) };
  });
}
