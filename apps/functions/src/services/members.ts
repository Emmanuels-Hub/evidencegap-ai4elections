import { ROLES, type Role } from "@evidencegap/contracts";
import { assertSameScope, type Scope } from "@evidencegap/domain";
import type { EvidenceDeps } from "./evidence.js";
import type { DocStore } from "./store.js";
import { appendAuditEvent } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const memberPath = (s: Scope, uid: string) => `${base(s)}/members/${uid}`;
const isRole = (r: unknown): r is Role => typeof r === "string" && (ROLES as readonly string[]).includes(r);

export interface MemberView { uid: string; email: string | null; role: Role; active: boolean; version: number; createdAt: string | null }
export interface Assignable { id: string; label: string; role: Role }

export type MemError = { ok: false; status: 400 | 404 | 409; code: "invalid_request" | "not_found" | "conflict"; message: string };
const fail = (status: MemError["status"], code: MemError["code"], message: string): MemError => ({ ok: false, status, code, message });

const toView = (uid: string, d: Record<string, unknown>): MemberView => ({
  uid, email: (d["email"] as string | undefined) ?? null, role: d["role"] as Role, active: d["active"] === true,
  version: typeof d["version"] === "number" ? d["version"] : 1, createdAt: (d["createdAt"] as string | undefined) ?? null,
});

async function allMembers(store: DocStore, s: Scope): Promise<MemberView[]> {
  const rows = await store.list(`${base(s)}/members`, { orderBy: "uid", limit: 500 });
  const out: MemberView[] = [];
  for (const r of rows) { try { assertSameScope(s, r.data); } catch { continue; } if (isRole(r.data["role"])) out.push(toView(r.id, r.data)); }
  return out;
}

/** Admin: every member of the project, active or revoked. */
export async function listMembers(store: DocStore, s: Scope): Promise<MemberView[]> {
  return allMembers(store, s);
}

/** Analyst+: active members only, as a picker for task assignment. Shows a label, never anything else about the person. */
export async function listAssignable(store: DocStore, s: Scope): Promise<Assignable[]> {
  return (await allMembers(store, s)).filter((m) => m.active).map((m) => ({ id: m.uid, label: m.email ?? `user ${m.uid.slice(0, 8)}`, role: m.role }));
}

/** Add a member, or reactivate a revoked one, with a role. An already active member is a conflict (change their role instead). */
export async function addMember(deps: EvidenceDeps, s: Scope, actor: string, input: { uid: string; email: string; role: Role }): Promise<{ ok: true; status: 201; body: MemberView } | MemError> {
  const nowIso = deps.now().toISOString();
  return deps.store.runTx(async (tx) => {
    const cur = await tx.get(memberPath(s, input.uid));
    if (cur && cur["active"] === true) return fail(409, "conflict", "That user is already a member; change their role instead");
    const version = (typeof cur?.["version"] === "number" ? cur["version"] : cur ? 1 : 0) + 1;
    const doc = { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, uid: input.uid, email: input.email, role: input.role, active: true, version, createdAt: (cur?.["createdAt"] as string | undefined) ?? nowIso, updatedAt: nowIso };
    tx.set(memberPath(s, input.uid), doc);
    await appendAuditEvent(tx, s, { actorId: actor, action: cur ? "member.reactivated" : "member.added", entityId: input.uid, metadata: { role: input.role } }, nowIso);
    return { ok: true as const, status: 201 as const, body: toView(input.uid, doc) };
  });
}

/**
 * Would the project still have an active admin after `uid` stops being one? The admin documents are re-read INSIDE the
 * transaction, so two admins demoting or revoking each other at the same moment conflict and one retries and is refused.
 */
async function lastAdminGuard(tx: { get(p: string): Promise<Record<string, unknown> | null> }, s: Scope, adminUids: string[], target: string): Promise<boolean> {
  let others = 0;
  for (const u of adminUids) {
    if (u === target) continue;
    const d = await tx.get(memberPath(s, u));
    if (d && d["active"] === true && d["role"] === "admin") others++;
  }
  return others >= 1;
}

async function change(deps: EvidenceDeps, s: Scope, actor: string, uid: string, expectedVersion: number, apply: (cur: Record<string, unknown>) => { next: Record<string, unknown>; action: string; demotesAdmin: boolean; meta: Record<string, string> }):
  Promise<{ ok: true; body: MemberView } | MemError> {
  const adminUids = (await allMembers(deps.store, s)).filter((m) => m.active && m.role === "admin").map((m) => m.uid);
  const nowIso = deps.now().toISOString();
  return deps.store.runTx(async (tx) => {
    const cur = await tx.get(memberPath(s, uid));
    try { assertSameScope(s, cur); } catch { return fail(404, "not_found", "Member not found"); }
    if (!cur || !isRole(cur["role"])) return fail(404, "not_found", "Member not found");
    const version = typeof cur["version"] === "number" ? cur["version"] : 1;
    if (version !== expectedVersion) return fail(409, "conflict", "Membership changed since you loaded it; reload and try again");
    const r = apply(cur);
    if (r.demotesAdmin && cur["active"] === true && cur["role"] === "admin" && !(await lastAdminGuard(tx, s, adminUids, uid))) {
      return fail(409, "conflict", "A project must keep at least one active admin; make someone else an admin first");
    }
    const doc = { ...r.next, version: version + 1, updatedAt: nowIso };
    tx.set(memberPath(s, uid), doc);
    await appendAuditEvent(tx, s, { actorId: actor, action: r.action, entityId: uid, metadata: r.meta }, nowIso);
    return { ok: true as const, body: toView(uid, doc) };
  });
}

export function changeRole(deps: EvidenceDeps, s: Scope, actor: string, uid: string, role: Role, expectedVersion: number) {
  return change(deps, s, actor, uid, expectedVersion, (cur) => ({ next: { ...cur, role }, action: "member.role_changed", demotesAdmin: role !== "admin", meta: { from: String(cur["role"]), to: role } }));
}

/** Revoke: the document is kept (inactive) so history stays readable; access ends immediately because every request re-checks it. */
export function revokeMember(deps: EvidenceDeps, s: Scope, actor: string, uid: string, expectedVersion: number) {
  return change(deps, s, actor, uid, expectedVersion, (cur) => ({ next: { ...cur, active: false }, action: "member.revoked", demotesAdmin: true, meta: { role: String(cur["role"]) } }));
}
