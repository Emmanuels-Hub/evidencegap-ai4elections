import { MemberAddBodySchema, MemberChangeBodySchema, MemberRevokeBodySchema } from "@evidencegap/contracts";
import { authorize, err, type Deps, type Reply } from "./handlers.js";
import { addMember, changeRole, listAssignable, listMembers, revokeMember } from "../services/members.js";

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function parseJson(raw: Uint8Array): { ok: true; value: Record<string, unknown> } | { ok: false } {
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false };
  } catch { return { ok: false }; }
}

/** GET .../members (admin): everyone, including revoked members. */
export async function getMembers(deps: Deps, auth: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  return { status: 200, body: { items: await listMembers(deps.evidence.store, a.scope) } };
}

/** GET .../assignable (analyst+): active members as {id, label, role}, for the task assignee picker. */
export async function getAssignable(deps: Deps, auth: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "analyst");
  if (!a.ok) return a.reply;
  return { status: 200, body: { items: await listAssignable(deps.evidence.store, a.scope) } };
}

/** POST .../members (admin): add or reactivate a user (they must already have an account) with a role. */
export async function postMember(deps: Deps, auth: string | undefined, orgId: string, projectId: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  const j = parseJson(raw);
  const b = j.ok ? MemberAddBodySchema.safeParse(j.value) : null;
  if (!b?.success) return err(400, "invalid_request", "An email address and a role are required");
  const email = b.data.email.trim().toLowerCase();
  const uid = await deps.identity.findUidByEmail(email);
  if (!uid) return err(404, "not_found", "No user with that email address. They need to sign up first.");
  const r = await addMember(deps.evidence, a.scope, a.uid, { uid, email, role: b.data.role });
  return r.ok ? { status: r.status, body: r.body } : err(r.status, r.code, r.message);
}

/** PATCH .../members/{uid} (admin): change a role. expectedVersion required (428). The last admin cannot be demoted. */
export async function patchMember(deps: Deps, auth: string | undefined, orgId: string, projectId: string, uid: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  if (!UID_RE.test(uid)) return err(404, "not_found", "Member not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = MemberChangeBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "A valid role and expectedVersion are required");
  const r = await changeRole(deps.evidence, a.scope, a.uid, uid, b.data.role, b.data.expectedVersion);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}

/** DELETE .../members/{uid} (admin): revoke access. expectedVersion required. The last admin cannot be removed. */
export async function deleteMember(deps: Deps, auth: string | undefined, orgId: string, projectId: string, uid: string, raw: Uint8Array): Promise<Reply> {
  const a = await authorize(deps, auth, orgId, projectId, "admin");
  if (!a.ok) return a.reply;
  if (!UID_RE.test(uid)) return err(404, "not_found", "Member not found");
  const j = parseJson(raw);
  if (!j.ok) return err(400, "invalid_request", "Body must be a JSON object");
  if (!("expectedVersion" in j.value)) return err(428, "precondition_required", "expectedVersion is required");
  const b = MemberRevokeBodySchema.safeParse(j.value);
  if (!b.success) return err(400, "invalid_request", "expectedVersion is required");
  const r = await revokeMember(deps.evidence, a.scope, a.uid, uid, b.data.expectedVersion);
  return r.ok ? { status: 200, body: r.body } : err(r.status, r.code, r.message);
}
