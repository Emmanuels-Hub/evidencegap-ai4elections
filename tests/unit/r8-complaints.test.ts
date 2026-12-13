import { describe, expect, it } from "vitest";
import { postEvidence } from "../../apps/functions/src/http/evidenceHandlers";
import { getComplaints, patchComplaint, postComplaint } from "../../apps/functions/src/http/m10Handlers";
import { deleteEvidence } from "../../apps/functions/src/http/m7Handlers";
import { listAudit } from "../../apps/functions/src/http/handlers";
import { confirmationPhrase } from "../../apps/functions/src/services/deletion";
import { evidencePath } from "../../apps/functions/src/services/evidence";
import { SCOPE, makeWorld } from "../helpers/memory";
import { bearer, body, drain, json, key, type World } from "../helpers/flow";

type C = { id: string; kind: string; state: string; version: number; message: string; mine: boolean; handledBy: string | null; decisionReason: string | null; ownerRole: string };
const file = (w: World, who: string, b: object, k = key("cmp")) => postComplaint(w.deps, bearer(who), "o1", "p1", json(b), k);
const list = async (w: World, who: string) => body<{ items: C[]; canManage: boolean }>(await getComplaints(w.deps, bearer(who), "o1", "p1"));
const patch = (w: World, who: string, id: string, b: object) => patchComplaint(w.deps, bearer(who), "o1", "p1", id, json(b));

describe("problem reports and complaints (R8, participant rules rule 7.6)", () => {
  it("any member can file one; strangers cannot; bad input and a missing key are refused; a retry does not duplicate", async () => {
    const w = makeWorld();
    const k = key("cmp");
    const a = await file(w, "obs1", { kind: "wrong_result", message: "The label says supported but my report was about a different unit." }, k);
    expect(a.status).toBe(201);
    const again = await file(w, "obs1", { kind: "wrong_result", message: "The label says supported but my report was about a different unit." }, k);
    expect(body<{ id: string }>(again).id).toBe(body<{ id: string }>(a).id);
    expect((await list(w, "obs1")).items).toHaveLength(1);
    expect((await file(w, "stranger", { kind: "bug", message: "x" })).status).toBe(404);
    expect((await file(w, "obs1", { kind: "nonsense", message: "x" })).status).toBe(400);
    expect((await file(w, "obs1", { kind: "bug", message: "   " })).status).toBe(400);
    expect((await file(w, "obs1", { kind: "bug", message: "x".repeat(1001) })).status).toBe(400);
    expect((await postComplaint(w.deps, bearer("obs1"), "o1", "p1", json({ kind: "bug", message: "x" }), undefined)).status).toBe(400);
    expect((await file(w, "obs1", { kind: "bug", message: "different text", }, k)).status).toBe(409); // same key, different request
  });

  it("people see only their own reports; reviewers and admins see the queue; the owner role is always a person role", async () => {
    const w = makeWorld();
    await file(w, "obs1", { kind: "translation", message: "Hausa wording on the guide is wrong." });
    await file(w, "obs2", { kind: "harmful_or_private", message: "A report names a person." });
    const mine1 = await list(w, "obs1");
    expect(mine1.items).toHaveLength(1);
    expect(mine1.items[0]).toMatchObject({ mine: true, ownerRole: "reviewer", state: "open" });
    expect(mine1.canManage).toBe(false);
    expect((await list(w, "analyst")).items).toHaveLength(0); // analysts file and see their own only
    const queue = await list(w, "rev");
    expect(queue.items).toHaveLength(2);
    expect(queue.canManage).toBe(true);
    expect((await list(w, "admin")).items).toHaveLength(2);
  });

  it("only reviewers answer; every step needs the current version, a close needs a reason, and a closed report never changes", async () => {
    const w = makeWorld();
    const id = body<{ id: string }>(await file(w, "obs1", { kind: "wrong_result", message: "Wrong label." })).id;
    expect((await patch(w, "obs1", id, { action: "take", expectedVersion: 1 })).status).toBe(403);
    expect((await patch(w, "analyst", id, { action: "take", expectedVersion: 1 })).status).toBe(403);
    expect((await patch(w, "rev", id, { action: "take" })).status).toBe(428);
    expect((await patch(w, "rev", id, { action: "take", expectedVersion: 5 })).status).toBe(409);
    expect((await patch(w, "rev", id, { action: "take", expectedVersion: 1 })).status).toBe(200);
    expect((await patch(w, "rev", id, { action: "take", expectedVersion: 2 })).status).toBe(409); // already being looked at
    expect((await patch(w, "rev", id, { action: "resolve", expectedVersion: 2 })).status).toBe(422); // reason needed
    const closed = await patch(w, "rev", id, { action: "resolve", reason: "Re-checked: label corrected after a new review.", expectedVersion: 2 });
    expect(closed.status).toBe(200);
    expect(body<C>(closed)).toMatchObject({ state: "resolved", decisionReason: "Re-checked: label corrected after a new review." });
    expect((await patch(w, "rev", id, { action: "not_actionable", reason: "again", expectedVersion: 3 })).status).toBe(409);
    expect((await patch(w, "rev", "does-not-exist", { action: "take", expectedVersion: 1 })).status).toBe(404);
    const mine = (await list(w, "obs1")).items[0]!;
    expect(mine).toMatchObject({ state: "resolved", mine: true }); // the person who filed it can see the answer
  });

  it("the audit trail records that a report was filed and handled, but never its words", async () => {
    const w = makeWorld();
    const secret = "PRIVATE-WORDS-4471";
    const id = body<{ id: string }>(await file(w, "obs1", { kind: "harmful_or_private", message: `It names ${secret}.` })).id;
    await patch(w, "rev", id, { action: "not_actionable", reason: `No action: ${secret} is already removed.`, expectedVersion: 1 });
    const audit = JSON.stringify(body(await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100" })));
    expect(audit).toContain("complaint.filed");
    expect(audit).toContain("complaint.updated");
    expect(audit).not.toContain(secret);
  });

  it("a person cannot flood the queue", async () => {
    const w = makeWorld();
    for (let i = 0; i < 20; i++) expect((await file(w, "obs1", { kind: "bug", message: `problem ${i}` })).status).toBe(201);
    expect((await file(w, "obs1", { kind: "bug", message: "one more" })).status).toBe(429);
    expect((await file(w, "obs2", { kind: "bug", message: "someone else is fine" })).status).toBe(201);
  });

  it("permanent deletion removes the words of a report about that evidence and keeps the record of how it was handled", async () => {
    const w = makeWorld();
    const ev = body<{ evidenceId: string }>(await postEvidence(w.deps, bearer("obs1"), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text: "Voting opened at PU-001.", pseudonym: "obs", originKind: "observer_report" }), headers: {} })).evidenceId;
    await drain(w);
    const id = body<{ id: string }>(await file(w, "obs2", { kind: "harmful_or_private", message: "ZEBRA5512 is quoted from this report.", subjectType: "evidence", subjectId: ev })).id;
    const ver = w.store.docs.get(evidencePath(SCOPE, ev))!["version"] as number;
    const r = await deleteEvidence(w.deps, bearer("admin"), "o1", "p1", ev, json({ reason: "withdrawn by the observer", expectedVersion: ver, confirmation: confirmationPhrase(ev) }));
    expect(r.status).toBeLessThan(300);
    await drain(w);
    const item = (await list(w, "rev")).items.find((c) => c.id === id)!;
    expect(item.message).toBe("[removed: source deleted]");
    expect(item.state).toBe("open"); // the record stays so the person still gets an answer
    expect(JSON.stringify([...w.store.docs.entries()])).not.toContain("ZEBRA5512");
  });
});
