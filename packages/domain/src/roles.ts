import type { Role } from "@evidencegap/contracts";

const RANK: Record<Role, number> = { contributor: 0, analyst: 1, reviewer: 2, admin: 3 };

/** Roles are cumulative (docs/API_CONTRACT.md). Contributor visibility restrictions are enforced per resource. */
export function hasRoleAtLeast(actual: Role | null | undefined, required: Role): boolean {
  if (!actual) return false;
  return RANK[actual] >= RANK[required];
}
