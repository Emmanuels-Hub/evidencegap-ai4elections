export interface Scope { orgId: string; projectId: string }

export class ScopeError extends Error {
  constructor(message = "scope mismatch") { super(message); this.name = "ScopeError"; }
}

/** Fail closed: every referenced document must carry exactly the request's org and project. */
export function assertSameScope(expected: Scope, doc: { orgId?: unknown; projectId?: unknown } | null | undefined): void {
  if (!doc || doc.orgId !== expected.orgId || doc.projectId !== expected.projectId) throw new ScopeError();
}
