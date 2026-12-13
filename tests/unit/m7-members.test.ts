import { describe, expect, it } from "vitest";
import { getCoverageHandler } from "../../apps/functions/src/http/m2Handlers";
import { postTask } from "../../apps/functions/src/http/m3Handlers";
import { deleteMember, getAssignable, getMembers, patchMember, postMember } from "../../apps/functions/src/http/m8Handlers";
import { postEvidence } from "../../apps/functions/src/http/evidenceHandlers";
import { listAudit } from "../../apps/functions/src/http/handlers";
import { makeWorld } from "../helpers/memory";
import { bearer, body, json, key } from "../helpers/flow";

type M = { uid: string; email: string | null; role: string; active: boolean; version: number; createdAt: string | null };
const world = () => makeWorld();
const add = (w: ReturnType<typeof world>, who: string, b: object) => postMember(w.deps, bearer(who), "o1", "p1", json(b));
const patch = (w: ReturnType<typeof world>, who: string, uid: string, b: object) => patchMember(w.deps, bearer(who), "o1", "p1", uid, json(b));
const revoke = (w: ReturnType<typeof world>, who: string, uid: string, b: object) => deleteMember(w.deps, bearer(who), "o1", "p1", uid, json(b));
const list = async (w: ReturnType<typeof world>) => body<{ items: M[] }>(await getMembers(w.deps, bearer("admin"), "o1", "p1")).items;
const cov = (w: ReturnType<typeof world>, who: string) => getCoverageHandler(w.deps, bearer(who), "o1", "p1", {}).then((r) => r.status);

describe("membership management is admin-only (EG-01)", () => {
  it("only admins list, add, change or revoke; analysts may only read the assignee picker; contributors nothing", async () => {
    const w = world();
    for (const who of ["obs1", "analyst", "rev"]) {
      expect((await getMembers(w.deps, bearer(who), "o1", "p1")).status).toBe(403);
      expect((await add(w, who, { email: "newbie@demo.test", role: "analyst" })).status).toBe(403);
      expect((await patch(w, who, "obs1", { role: "analyst", expectedVersion: 1 })).status).toBe(403);
      expect((await revoke(w, who, "obs1", { expectedVersion: 1 })).status).toBe(403);
    }
    expect((await getAssignable(w.deps, bearer("analyst"), "o1", "p1")).status).toBe(200);
    expect((await getAssignable(w.deps, bearer("obs1"), "o1", "p1")).status).toBe(403);
    expect((await getMembers(w.deps, bearer("stranger"), "o1", "p1")).status).toBe(404);
    expect((await getMembers(w.deps, bearer("admin"), "o1", "p2")).status).toBe(404); // admin of p1 has no power in p2
    expect((await add(w, "admin", { email: "newbie@demo.test", role: "analyst" })).status).toBe(201);
    expect((await postMember(w.deps, bearer("admin"), "o1", "p2", json({ email: "obs1@demo.test", role: "analyst" }))).status).toBe(404);
  });
});

describe("adding, changing and revoking members takes effect immediately", () => {
  it("adds by email (case-insensitive), rejects unknown accounts, duplicates, bad roles and bad input", async () => {
    const w = world();
    expect((await add(w, "admin", { email: "nobody@example.org", role: "analyst" })).status).toBe(404);
    expect((await add(w, "admin", { email: "newbie@demo.test", role: "superuser" })).status).toBe(400);
    expect((await add(w, "admin", { email: "not-an-email", role: "analyst" })).status).toBe(400);
    expect((await add(w, "admin", { role: "analyst" })).status).toBe(400);
    expect(await cov(w, "newbie")).toBe(404); // not a member yet
    const r = await add(w, "admin", { email: "  NewBie@Demo.Test ", role: "analyst" });
    expect(r.status).toBe(201);
    expect(body<M>(r)).toMatchObject({ uid: "newbie", email: "newbie@demo.test", role: "analyst", active: true, version: 1 });
    expect(await cov(w, "newbie")).toBe(200); // effective at once
    expect((await add(w, "admin", { email: "newbie@demo.test", role: "reviewer" })).status).toBe(409); // already a member
  });

  it("changes a role with expectedVersion (428 / 409) and the new permissions apply at once", async () => {
    const w = world();
    await add(w, "admin", { email: "newbie@demo.test", role: "analyst" });
    expect((await patch(w, "admin", "newbie", { role: "contributor" })).status).toBe(428);
    expect((await patch(w, "admin", "newbie", { role: "contributor", expectedVersion: 7 })).status).toBe(409);
    expect((await patch(w, "admin", "newbie", { role: "nonsense", expectedVersion: 1 })).status).toBe(400);
    expect((await patch(w, "admin", "ghost", { role: "analyst", expectedVersion: 1 })).status).toBe(404);
    expect((await patch(w, "admin", "newbie", { role: "contributor", expectedVersion: 1 })).status).toBe(200);
    expect(await cov(w, "newbie")).toBe(403); // a contributor cannot read coverage
    expect((await patch(w, "admin", "newbie", { role: "reviewer", expectedVersion: 1 })).status).toBe(409); // stale: version is now 2
    expect(body<M>(await patch(w, "admin", "newbie", { role: "reviewer", expectedVersion: 2 }))).toMatchObject({ role: "reviewer", version: 3 });
  });

  it("seed-style member documents without a version are treated as version 1", async () => {
    const w = world();
    expect((await patch(w, "admin", "obs1", { role: "analyst", expectedVersion: 1 })).status).toBe(200);
    expect((await list(w)).find((m) => m.uid === "obs1")).toMatchObject({ role: "analyst", version: 2 });
  });

  it("revoking ends access immediately but keeps the record; reactivating restores it and keeps history", async () => {
    const w = world();
    await add(w, "admin", { email: "newbie@demo.test", role: "contributor" });
    expect((await postEvidence(w.deps, bearer("newbie"), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text: "x 1", pseudonym: "p", originKind: "other" }), headers: {} })).status).toBe(202);
    expect((await revoke(w, "admin", "newbie", {})).status).toBe(428);
    expect((await revoke(w, "admin", "newbie", { expectedVersion: 5 })).status).toBe(409);
    expect((await revoke(w, "admin", "newbie", { expectedVersion: 1 })).status).toBe(200);
    expect((await postEvidence(w.deps, bearer("newbie"), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text: "y 2", pseudonym: "p", originKind: "other" }), headers: {} })).status).toBe(404);
    const rec = (await list(w)).find((m) => m.uid === "newbie")!;
    expect(rec).toMatchObject({ active: false, role: "contributor", version: 2 });
    expect((await getAssignable(w.deps, bearer("analyst"), "o1", "p1").then((r) => body<{ items: Array<{ id: string }> }>(r).items)).map((i) => i.id)).not.toContain("newbie");
    const back = await add(w, "admin", { email: "newbie@demo.test", role: "analyst" });
    expect(back.status).toBe(201);
    expect(body<M>(back)).toMatchObject({ active: true, role: "analyst", version: 3, createdAt: rec.createdAt });
  });

  it("a revoked member cannot be assigned a task, and an active one can be picked from the assignee list", async () => {
    const w = world();
    await add(w, "admin", { email: "newbie@demo.test", role: "contributor" });
    const picker = body<{ items: Array<{ id: string; label: string; role: string }> }>(await getAssignable(w.deps, bearer("analyst"), "o1", "p1")).items;
    expect(picker.find((p) => p.id === "newbie")).toMatchObject({ label: "newbie@demo.test", role: "contributor" });
    const mk = (assigneeId: string) => postTask(w.deps, bearer("analyst"), "o1", "p1", json({ title: "Verify", assigneeId }), key("task"));
    expect((await mk("newbie")).status).toBe(201);
    await revoke(w, "admin", "newbie", { expectedVersion: 1 });
    expect((await mk("newbie")).status).toBe(422);
  });
});

describe("a project always keeps an admin (last-admin guard)", () => {
  it("the only admin can neither revoke nor demote themselves", async () => {
    const w = world();
    const admins = (await list(w)).filter((m) => m.active && m.role === "admin");
    expect(admins.map((a) => a.uid)).toEqual(["admin"]);
    expect((await revoke(w, "admin", "admin", { expectedVersion: 1 })).status).toBe(409);
    expect((await patch(w, "admin", "admin", { role: "reviewer", expectedVersion: 1 })).status).toBe(409);
    expect((await patch(w, "admin", "admin", { role: "admin", expectedVersion: 1 })).status).toBe(200); // keeping the role is fine
  });

  it("with a second admin the first can step down, and then the guard applies to the remaining one", async () => {
    const w = world();
    expect((await patch(w, "admin", "rev2nd", { role: "admin", expectedVersion: 1 })).status).toBe(200);
    expect((await patch(w, "admin", "admin", { role: "reviewer", expectedVersion: 1 })).status).toBe(200);
    expect((await revoke(w, "rev2nd", "rev2nd", { expectedVersion: 2 })).status).toBe(409); // now the last admin
    expect((await patch(w, "rev2nd", "admin", { role: "admin", expectedVersion: 2 })).status).toBe(200);
  });

  it("two admins removing each other at the same moment cannot leave the project without an admin", async () => {
    const w = world();
    await patch(w, "admin", "rev2nd", { role: "admin", expectedVersion: 1 });
    // versions: "admin" is still at 1 (seed document), "rev2nd" is at 2 after the promotion; both are current, so only the guard can stop one of them
    const results = await Promise.all([revoke(w, "admin", "rev2nd", { expectedVersion: 2 }), revoke(w, "rev2nd", "admin", { expectedVersion: 1 })]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(1);
    expect((await list(w)).filter((m) => m.active && m.role === "admin")).toHaveLength(1);
  });
});

describe("membership changes are audited without personal detail", () => {
  it("records who changed whom and the role, never the email", async () => {
    const w = world();
    await add(w, "admin", { email: "newbie@demo.test", role: "analyst" });
    await patch(w, "admin", "newbie", { role: "reviewer", expectedVersion: 1 });
    await revoke(w, "admin", "newbie", { expectedVersion: 2 });
    let all = "";
    for (let cursor: string | undefined; ;) {
      const page = body<{ items: Array<{ action: string }>; next_cursor: string | null }>(await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100", cursor }));
      all += JSON.stringify(page.items);
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
    for (const a of ["member.added", "member.role_changed", "member.revoked"]) expect(all).toContain(a);
    expect(all).not.toContain("newbie@demo.test");
  });
});
