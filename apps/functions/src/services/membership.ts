import { ProjectMembershipSchema, type Role } from "@evidencegap/contracts";
import { assertSameScope, type Scope } from "@evidencegap/domain";

export interface MembershipRepo {
  /** Reads orgs/{orgId}/projects/{projectId}/members/{uid}. Returns raw data or null. */
  getProjectMembership(scope: Scope, uid: string): Promise<unknown | null>;
}

/** Returns the caller's role, or null for no/inactive/malformed/mismatched membership (fail closed). */
export async function resolveProjectRole(repo: MembershipRepo, scope: Scope, uid: string): Promise<Role | null> {
  const raw = await repo.getProjectMembership(scope, uid);
  if (raw == null) return null;
  const parsed = ProjectMembershipSchema.safeParse(raw);
  if (!parsed.success) return null;
  try { assertSameScope(scope, parsed.data); } catch { return null; }
  if (!parsed.data.active || parsed.data.uid !== uid) return null;
  return parsed.data.role;
}
