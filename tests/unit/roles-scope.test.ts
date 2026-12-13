import { describe, expect, it } from "vitest";
import { hasRoleAtLeast, assertSameScope, ScopeError } from "@evidencegap/domain";

describe("roles", () => {
  it("is cumulative", () => {
    expect(hasRoleAtLeast("admin", "reviewer")).toBe(true);
    expect(hasRoleAtLeast("analyst", "reviewer")).toBe(false);
    expect(hasRoleAtLeast("contributor", "contributor")).toBe(true);
  });
  it("denies missing role", () => {
    expect(hasRoleAtLeast(null, "contributor")).toBe(false);
    expect(hasRoleAtLeast(undefined, "contributor")).toBe(false);
  });
});

describe("scope", () => {
  const scope = { orgId: "o1", projectId: "p1" };
  it("accepts same org and project", () => {
    expect(() => assertSameScope(scope, { orgId: "o1", projectId: "p1" })).not.toThrow();
  });
  it("rejects cross-project, cross-org and missing documents", () => {
    expect(() => assertSameScope(scope, { orgId: "o1", projectId: "p2" })).toThrow(ScopeError);
    expect(() => assertSameScope(scope, { orgId: "o2", projectId: "p1" })).toThrow(ScopeError);
    expect(() => assertSameScope(scope, null)).toThrow(ScopeError);
    expect(() => assertSameScope(scope, {})).toThrow(ScopeError);
  });
});
