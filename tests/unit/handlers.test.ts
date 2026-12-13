import { describe, expect, it } from "vitest";
import { getProjectSummary, listAudit, healthLive, readProviderMode, type Deps } from "../../apps/functions/src/http/handlers";
import { assertSafeRuntime, extractBearerToken } from "../../apps/functions/src/security/auth";
import { MemoryBlobs, MemoryStore } from "../helpers/memory";
import { MockProvider } from "../../apps/functions/src/providers/mock";

const members: Record<string, unknown> = {
  "o1/p1/rev": { schemaVersion: 1, orgId: "o1", projectId: "p1", uid: "rev", role: "reviewer", active: true },
  "o1/p1/gone": { schemaVersion: 1, orgId: "o1", projectId: "p1", uid: "gone", role: "admin", active: false },
  "o1/p1/wrongscope": { schemaVersion: 1, orgId: "o1", projectId: "OTHER", uid: "wrongscope", role: "admin", active: true },
  "o1/p1/garbage": { role: "superuser" },
};
for (const [uid, role] of [["contrib", "contributor"], ["analyst", "analyst"], ["admin", "admin"]] as const) {
  members[`o1/p1/${uid}`] = { schemaVersion: 1, orgId: "o1", projectId: "p1", uid, role, active: true };
}
const auditRows = Array.from({ length: 5 }, (_, i) => ({
  sequence: i + 1, actorId: "u", action: "a", entityId: "e" + i, at: "2026-11-12T00:00:00Z", eventHash: "h" + i, prevHash: "p" + i,
  metadata: { secret: "must-not-leak" }, orgId: "o1", projectId: "p1",
}));
const deps: Deps = {
  verifyToken: async (t) => { if (t === "bad") throw new Error("x"); return { uid: t }; },
  repo: {
    getProjectMembership: async (s, uid) => members[`${s.orgId}/${s.projectId}/${uid}`] ?? null,
    listAuditEvents: async (_s, after, limit) => auditRows.filter((r) => r.sequence > after).slice(0, limit),
  },
  evidence: { store: new MemoryStore(), blobs: new MemoryBlobs(), now: () => new Date(), provider: new MockProvider() },
  identity: { findUidByEmail: async () => null },
  providerMode: "mock",
  synthetic: true,
};

describe("api handlers", () => {
  it("health reports mock mode labels", () => {
    expect(healthLive(deps).body).toEqual({ status: "ok", providerMode: "mock", synthetic: true });
  });
  it("401 without or with invalid token", async () => {
    expect((await getProjectSummary(deps, undefined, "o1", "p1")).status).toBe(401);
    expect((await getProjectSummary(deps, "Bearer bad", "o1", "p1")).status).toBe(401);
    expect((await getProjectSummary(deps, "Basic abc", "o1", "p1")).status).toBe(401);
  });
  it("200 with role for active member", async () => {
    const r = await getProjectSummary(deps, "Bearer rev", "o1", "p1");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ role: "reviewer", providerMode: "mock" });
  });
  it("404 for non-member, revoked, wrong-scope doc, malformed doc and other project", async () => {
    for (const uid of ["nobody", "gone", "wrongscope", "garbage"]) {
      expect((await getProjectSummary(deps, `Bearer ${uid}`, "o1", "p1")).status).toBe(404);
    }
    expect((await getProjectSummary(deps, "Bearer rev", "o1", "p2")).status).toBe(404);
  });
  it("400 for malformed ids", async () => {
    expect((await getProjectSummary(deps, "Bearer rev", "o1", "../x")).status).toBe(400);
  });
  it("unknown provider mode falls back to mock", () => {
    expect(readProviderMode("bogus")).toBe("mock");
    expect(readProviderMode("live")).toBe("live");
  });
  it("rejects emulator settings outside emulator", () => {
    expect(() => assertSafeRuntime({ FIRESTORE_EMULATOR_HOST: "x" })).toThrow();
    expect(() => assertSafeRuntime({ AUTH_BYPASS: "1" })).toThrow();
    expect(() => assertSafeRuntime({ FUNCTIONS_EMULATOR: "true", FIRESTORE_EMULATOR_HOST: "x" })).not.toThrow();
    expect(extractBearerToken("Bearer abc")).toBe("abc");
    expect(extractBearerToken("abc")).toBeNull();
  });
});

describe("role gate: GET audit (reviewer+)", () => {
  const call = (who: string | null, org = "o1", project = "p1", q: { limit?: string; cursor?: string } = {}) =>
    listAudit(deps, who === null ? undefined : `Bearer ${who}`, org, project, q);

  it("401 unauthenticated", async () => { expect((await call(null)).status).toBe(401); });
  it("403 for contributor and analyst (members below reviewer)", async () => {
    expect((await call("contrib")).status).toBe(403);
    expect((await call("analyst")).status).toBe(403);
  });
  it("404 for non-members, revoked members and other projects", async () => {
    for (const uid of ["nobody", "gone"]) expect((await call(uid)).status).toBe(404);
    expect((await call("rev", "o1", "p2")).status).toBe(404);
    expect((await call("rev", "o2", "p1")).status).toBe(404);
  });
  it("200 for reviewer and admin, without event metadata", async () => {
    for (const uid of ["rev", "admin"]) {
      const r = await call(uid);
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain("must-not-leak");
      expect(JSON.stringify(r.body)).not.toContain("metadata");
    }
  });
  it("paginates with an opaque cursor", async () => {
    const first = await call("rev", "o1", "p1", { limit: "2" });
    const b1 = first.body as { items: Array<{ sequence: number }>; next_cursor: string | null };
    expect(b1.items.map((i) => i.sequence)).toEqual([1, 2]);
    expect(b1.next_cursor).not.toBeNull();
    const second = await call("rev", "o1", "p1", { limit: "10", cursor: b1.next_cursor! });
    const b2 = second.body as { items: Array<{ sequence: number }>; next_cursor: string | null };
    expect(b2.items.map((i) => i.sequence)).toEqual([3, 4, 5]);
    expect(b2.next_cursor).toBeNull();
  });
  it("400 for bad limit or cursor", async () => {
    for (const q of [{ limit: "0" }, { limit: "101" }, { limit: "x" }, { cursor: "!!!" }, { cursor: Buffer.from("-1").toString("base64url") }]) {
      expect((await call("rev", "o1", "p1", q)).status).toBe(400);
    }
  });
});

describe("role gate: project summary allows every active role", () => {
  it("contributor can read the summary", async () => {
    expect((await getProjectSummary(deps, "Bearer contrib", "o1", "p1")).status).toBe(200);
  });
});
