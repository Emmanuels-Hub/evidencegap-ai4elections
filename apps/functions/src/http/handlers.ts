import {
  OrgIdSchema, ProjectIdSchema, ProviderModeSchema,
  type ErrorResponse, type ProjectSummaryResponse, type HealthLive, type ProviderMode, type AuditListResponse, type Role,
} from "@evidencegap/contracts";
import { hasRoleAtLeast, type Scope } from "@evidencegap/domain";
import { extractBearerToken, type TokenVerifier } from "../security/auth.js";
import { resolveProjectRole, type MembershipRepo } from "../services/membership.js";
import type { EvidenceDeps } from "../services/evidence.js";

export interface AuditRepo {
  /** Events with sequence greater than afterSequence, ascending, at most limit. */
  listAuditEvents(scope: Scope, afterSequence: number, limit: number): Promise<Array<Record<string, unknown>>>;
}

export interface Deps {
  verifyToken: TokenVerifier;
  repo: MembershipRepo & AuditRepo;
  providerMode: ProviderMode;
  synthetic: boolean;
  evidence: EvidenceDeps;
  /** Looks up an existing account by email (Firebase Auth). Used only by admin membership management. */
  identity: { findUidByEmail(email: string): Promise<string | null> };
}
export interface Reply { status: number; body: HealthLive | ProjectSummaryResponse | AuditListResponse | ErrorResponse | object; /** A private file to stream instead of JSON (authorised downloads only). */ file?: { bytes: Uint8Array; contentType: string; filename: string } }

export const err = (status: number, code: ErrorResponse["error"]["code"], message: string): Reply => ({ status, body: { error: { code, message } } });

export function readProviderMode(value: string | undefined): ProviderMode {
  const parsed = ProviderModeSchema.safeParse(value ?? "mock");
  return parsed.success ? parsed.data : "mock";
}

export function healthLive(deps: Pick<Deps, "providerMode" | "synthetic">): Reply {
  return { status: 200, body: { status: "ok", providerMode: deps.providerMode, synthetic: deps.synthetic } };
}

type Authorized = { ok: true; uid: string; role: Role; scope: Scope } | { ok: false; reply: Reply };

/**
 * Single gate for project routes: verifies the token, resolves membership from Firestore and checks the
 * minimum role. Order matters: 401 (no/bad token) → 400 (bad ids) → 404 (not a member: never reveals whether
 * the project exists) → 403 (member with insufficient role).
 */
export async function authorize(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, minRole: Role): Promise<Authorized> {
  const token = extractBearerToken(authHeader);
  if (!token) return { ok: false, reply: err(401, "unauthenticated", "Missing bearer token") };
  let uid: string;
  try { uid = (await deps.verifyToken(token)).uid; } catch { return { ok: false, reply: err(401, "unauthenticated", "Invalid or expired token") }; }
  const o = OrgIdSchema.safeParse(orgId), p = ProjectIdSchema.safeParse(projectId);
  if (!o.success || !p.success) return { ok: false, reply: err(400, "invalid_request", "Invalid identifier") };
  const scope = { orgId: o.data, projectId: p.data };
  const role = await resolveProjectRole(deps.repo, scope, uid);
  if (!role) return { ok: false, reply: err(404, "not_found", "Project not found") };
  if (!hasRoleAtLeast(role, minRole)) return { ok: false, reply: err(403, "forbidden", "Insufficient role") };
  return { ok: true, uid, role, scope };
}

/** GET /organisations/{orgId}/projects/{projectId}: member-only project summary. */
export async function getProjectSummary(deps: Deps, authHeader: string | undefined, orgId: string, projectId: string): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "contributor");
  if (!a.ok) return a.reply;
  return { status: 200, body: { orgId: a.scope.orgId, projectId: a.scope.projectId, role: a.role, providerMode: deps.providerMode, synthetic: deps.synthetic } };
}

const AUDIT_DEFAULT_LIMIT = 25;
const AUDIT_MAX_LIMIT = 100;

/** GET /organisations/{orgId}/projects/{projectId}/audit?limit=&cursor= — reviewer+. Cursor is opaque base64 of the last sequence. */
export async function listAudit(
  deps: Deps, authHeader: string | undefined, orgId: string, projectId: string, query: { limit?: string | undefined; cursor?: string | undefined },
): Promise<Reply> {
  const a = await authorize(deps, authHeader, orgId, projectId, "reviewer");
  if (!a.ok) return a.reply;
  let limit = AUDIT_DEFAULT_LIMIT;
  if (query.limit !== undefined) {
    limit = Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > AUDIT_MAX_LIMIT) return err(400, "invalid_request", "limit must be 1-100");
  }
  let after = 0;
  if (query.cursor !== undefined) {
    const decoded = /^[A-Za-z0-9_-]{1,32}$/.test(query.cursor) ? Buffer.from(query.cursor, "base64url").toString("utf8") : "";
    if (!/^\d{1,15}$/.test(decoded)) return err(400, "invalid_request", "Invalid cursor");
    after = Number(decoded);
  }
  const rows = await deps.repo.listAuditEvents(a.scope, after, limit + 1);
  const page = rows.slice(0, limit);
  const items = page.map((r) => ({
    sequence: Number(r["sequence"]), actorId: (r["actorId"] as string | null) ?? null, action: String(r["action"]), entityId: String(r["entityId"]),
    at: String(r["at"]), eventHash: String(r["eventHash"]), prevHash: String(r["prevHash"]),
  }));
  const last = items[items.length - 1];
  const next_cursor = rows.length > limit && last ? Buffer.from(String(last.sequence)).toString("base64url") : null;
  return { status: 200, body: { items, next_cursor } };
}
