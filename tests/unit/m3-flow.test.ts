import { describe, expect, it } from "vitest";
import { postEvidence } from "../../apps/functions/src/http/evidenceHandlers";
import { getClaims, getCoverageHandler, postClaimReview, postPlan } from "../../apps/functions/src/http/m2Handlers";
import { getRelationships, getTaskHandler, getTasks, patchTask, postAnalyse, postEligibility, postRelationshipReview, postTask } from "../../apps/functions/src/http/m3Handlers";
import { listAudit } from "../../apps/functions/src/http/handlers";
import { processJob } from "../../apps/functions/src/services/jobs";
import { evidencePath, jobPath } from "../../apps/functions/src/services/evidence";
import { SCOPE, makeWorld } from "../helpers/memory";

type World = ReturnType<typeof makeWorld>;
const enc = (s: string) => new TextEncoder().encode(s);
const json = (o: unknown) => enc(JSON.stringify(o));
const bearer = (u: string) => `Bearer ${u}`;
const body = <T>(r: { body: unknown }) => r.body as T;
let n = 0;
const key = (p: string) => `${p}-${String(++n).padStart(6, "0")}`;

const plan = [
  { locationCode: "PU-001", eventType: "opening", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
  { locationCode: "PU-002", eventType: "opening", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
];
const report = (loc: string, hhmm: string, extra = "") => `At fictional polling unit ${loc}, voting opened at ${hhmm} WAT on 1 December 2026.${extra}`;

async function drain(w: World) {
  for (let i = 0; i < 200; i++) {
    const queued = [...w.store.docs.entries()].filter(([k, v]) => k.includes("/outbox_jobs/") && v["status"] === "queued");
    if (queued.length === 0) return;
    for (const [k] of queued) await processJob(w.deps.evidence, SCOPE, k.split("/").pop()!);
  }
  throw new Error("jobs did not settle");
}
async function world() {
  const w = makeWorld();
  await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots: plan, reason: "p" }), key("plan"));
  return w;
}
const submit = async (w: World, who: string, text: string) =>
  body<{ evidenceId: string }>(await postEvidence(w.deps, bearer(who), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text, pseudonym: "obs", originKind: "observer_report" }), headers: {} })).evidenceId;
type ClaimRow = { id: string; version: number; evidenceId: string; state: string; structured: Record<string, string | null> };
const claims = async (w: World) => body<{ items: ClaimRow[] }>(await getClaims(w.deps, bearer("analyst"), "o1", "p1", {})).items;
const confirmAll = async (w: World) => { for (const c of await claims(w)) if (c.state === "proposed" && c.structured["locationCode"]) await postClaimReview(w.deps, bearer("rev"), "o1", "p1", c.id, json({ decision: "confirmed", expectedVersion: c.version })); };
const analyse = async (w: World, who = "analyst") => { const r = await postAnalyse(w.deps, bearer(who), "o1", "p1", key("an")); if (r.status === 202) await drain(w); return r; };
type Rel = { id: string; kind: string; state: string; version: number; stale: boolean; leftQuote: string; rightQuote: string; independence: string; similarity: number | null };
const rels = async (w: World) => body<{ items: Rel[]; note: string }>(await getRelationships(w.deps, bearer("analyst"), "o1", "p1", {}));
const coverage = async (w: World) => body<{ received: number }>(await getCoverageHandler(w.deps, bearer("analyst"), "o1", "p1", {}));
const reviewRel = (w: World, who: string, id: string, b: object) => postRelationshipReview(w.deps, bearer(who), "o1", "p1", id, json(b));

describe("relationship suggestions (EG-05 / EG-06, AT-05, AT-06, AT-18)", () => {
  it("AT-06: 08:30 vs 10:20 for the same opening is a POSSIBLE contradiction citing both excerpts; reviewer decides", async () => {
    const w = await world();
    await submit(w, "obs1", report("PU-001", "08:30"));
    await submit(w, "obs2", report("PU-001", "10:20"));
    await drain(w);
    await confirmAll(w);
    expect((await analyse(w)).status).toBe(202);
    const { items, note } = await rels(w);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "possible_contradiction", state: "proposed", stale: false, independence: "not_established" });
    expect([items[0]!.leftQuote, items[0]!.rightQuote].sort()).toEqual([report("PU-001", "08:30"), report("PU-001", "10:20")].sort());
    expect(note).toMatch(/never changes that/);
    // distinct-slot coverage is unaffected: still one covered slot
    expect((await coverage(w)).received).toBe(1);
  });

  it("only reviewers decide; version required; stale decisions 409; rejection needs a reason; re-analysis never overwrites a decision", async () => {
    const w = await world();
    await submit(w, "obs1", report("PU-001", "08:30"));
    await submit(w, "obs2", report("PU-001", "10:20"));
    await drain(w);
    await confirmAll(w);
    await analyse(w);
    const [r] = (await rels(w)).items;
    for (const who of ["obs1", "analyst"]) expect((await reviewRel(w, who, r!.id, { decision: "accepted", expectedVersion: 1 })).status).toBe(403);
    expect((await reviewRel(w, "rev", r!.id, { decision: "accepted" })).status).toBe(428);
    expect((await reviewRel(w, "rev", r!.id, { decision: "rejected", expectedVersion: 1 })).status).toBe(422);
    expect((await reviewRel(w, "rev", r!.id, { decision: "accepted", expectedVersion: 1 })).status).toBe(200);
    expect((await reviewRel(w, "rev2nd", r!.id, { decision: "rejected", reason: "x", expectedVersion: 1 })).status).toBe(409);
    await analyse(w); // new run over the same claims
    const after = (await rels(w)).items;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ state: "accepted", version: 2, independence: "not_established" });
    expect([...w.store.docs.keys()].filter((k) => k.includes("/relationship_revisions/"))).toHaveLength(1);
  });

  it("AT-05 / C04: queue reports at 09:00 and 12:00 are NOT suggested as contradictory", async () => {
    const w = await world();
    const e1 = await submit(w, "obs1", "PU-001 queue was short at 09:00 with 5 people.");
    const e2 = await submit(w, "obs2", "PU-001 queue was long at 12:00 with 80 people.");
    await drain(w);
    for (const c of await claims(w)) {
      const t = c.evidenceId === e1 ? "2026-12-01T09:00:00+01:00" : "2026-12-01T12:00:00+01:00";
      expect((await postClaimReview(w.deps, bearer("rev"), "o1", "p1", c.id, json({ decision: "confirmed", expectedVersion: c.version, reason: "Reviewer read location and time from the text", corrected: { locationCode: "PU-001", eventType: "queue", eventTime: t } }))).status).toBe(200);
    }
    expect(e1).not.toBe(e2);
    await analyse(w);
    expect((await rels(w)).items).toEqual([]);
  });

  it("C05: different locations are never related", async () => {
    const w = await world();
    await submit(w, "obs1", report("PU-001", "08:30"));
    await submit(w, "obs2", report("PU-002", "10:20"));
    await drain(w);
    await confirmAll(w);
    await analyse(w);
    expect((await rels(w)).items).toEqual([]);
  });

  it("AT-18: several paraphrases of one report give possible relationships only, never confirmed independent sources", async () => {
    const w = await world();
    const base = "At polling unit PU-001 voting opened at 08:30 and the queue was orderly with about 40 voters present";
    for (let i = 0; i < 6; i++) await submit(w, `obs${(i % 4) + 1}`, `${base} observer note ${i}`);
    await drain(w);
    await analyse(w);
    const { items } = await rels(w);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((r) => ["possible_duplicate", "shared_origin"].includes(r.kind) && r.state === "proposed" && r.independence === "not_established")).toBe(true);
    expect(items.every((r) => r.similarity !== null && r.similarity >= 0.6)).toBe(true);
    expect((await coverage(w)).received).toBe(0); // proposals never count
  });

  it("a withdrawn source makes its suggestions stale and undecidable (and coverage drops)", async () => {
    const w = await world();
    await submit(w, "obs1", report("PU-001", "08:30"));
    const e2 = await submit(w, "obs2", report("PU-001", "10:20"));
    await drain(w);
    await confirmAll(w);
    await analyse(w);
    const [r] = (await rels(w)).items;
    const ev = w.store.docs.get(evidencePath(SCOPE, e2))!;
    expect((await postEligibility(w.deps, bearer("rev"), "o1", "p1", e2, json({ eligibility: "withdrawn", reason: "Observer withdrew the report", expectedVersion: ev["version"] }))).status).toBe(200);
    expect((await rels(w)).items[0]).toMatchObject({ stale: true });
    expect((await reviewRel(w, "rev", r!.id, { decision: "accepted", expectedVersion: 1 })).status).toBe(409);
    expect((await coverage(w)).received).toBe(1); // the other report still counts
  });

  it("analysis is analyst+ only, needs an Idempotency-Key and replays", async () => {
    const w = await world();
    expect((await postAnalyse(w.deps, bearer("obs1"), "o1", "p1", key("an"))).status).toBe(403);
    expect((await postAnalyse(w.deps, bearer("analyst"), "o1", "p1", undefined)).status).toBe(400);
    const k = key("an");
    const a = await postAnalyse(w.deps, bearer("analyst"), "o1", "p1", k);
    const b = await postAnalyse(w.deps, bearer("analyst"), "o1", "p1", k);
    expect(b.body).toEqual(a.body);
    expect([...w.store.docs.keys()].filter((x) => x.includes("/outbox_jobs/analyse-"))).toHaveLength(1);
    await drain(w);
    expect(w.store.docs.get(jobPath(SCOPE, (a.body as { jobId: string }).jobId))).toMatchObject({ status: "succeeded", created: 0 });
    expect((await getRelationships(w.deps, bearer("obs1"), "o1", "p1", {})).status).toBe(403);
    expect((await getRelationships(w.deps, bearer("analyst"), "o1", "p1", { kind: "bogus" })).status).toBe(400);
  });
});

describe("evidence eligibility (reviewer decisions)", () => {
  it("needs reviewer+, a reason and the current version; withdrawn is terminal; excluded can be restored", async () => {
    const w = await world();
    const e = await submit(w, "obs1", report("PU-001", "08:30"));
    await drain(w);
    const v = () => w.store.docs.get(evidencePath(SCOPE, e))!["version"];
    const send = (who: string, b: object) => postEligibility(w.deps, bearer(who), "o1", "p1", e, json(b));
    expect((await send("analyst", { eligibility: "excluded", reason: "x", expectedVersion: v() })).status).toBe(403);
    expect((await send("rev", { eligibility: "excluded", reason: "", expectedVersion: v() })).status).toBe(400);
    expect((await send("rev", { eligibility: "excluded", reason: "x" })).status).toBe(428);
    expect((await send("rev", { eligibility: "excluded", reason: "Looks fabricated", expectedVersion: 99 })).status).toBe(409);
    expect((await send("rev", { eligibility: "excluded", reason: "Looks fabricated", expectedVersion: v() })).status).toBe(200);
    expect((await send("rev", { eligibility: "excluded", reason: "again", expectedVersion: v() })).status).toBe(409);
    expect((await send("rev", { eligibility: "active", reason: "Checked, restoring", expectedVersion: v() })).status).toBe(200);
    expect((await send("rev", { eligibility: "withdrawn", reason: "Observer asked", expectedVersion: v() })).status).toBe(200);
    expect((await send("rev", { eligibility: "active", reason: "undo", expectedVersion: v() })).status).toBe(409);
    expect([...w.store.docs.keys()].filter((k) => k.includes("/evidence_eligibility_events/"))).toHaveLength(3);
  });

  it("excluding evidence before its jobs run cancels them", async () => {
    const w = await world();
    const e = await submit(w, "obs1", report("PU-001", "08:30"));
    const p = evidencePath(SCOPE, e);
    await postEligibility(w.deps, bearer("rev"), "o1", "p1", e, json({ eligibility: "excluded", reason: "bad", expectedVersion: w.store.docs.get(p)!["version"] }));
    await drain(w);
    expect(w.store.docs.get(jobPath(SCOPE, `extract-${e}`))).toMatchObject({ status: "cancelled", errorCode: "not_eligible" });
    expect((await claims(w))).toHaveLength(0);
  });
});

describe("verification tasks (EG-09, AT-14)", () => {
  const create = (w: World, who: string, b: object, k = key("task")) => postTask(w.deps, bearer(who), "o1", "p1", json(b), k);
  const patch = (w: World, who: string, id: string, b: object) => patchTask(w.deps, bearer(who), "o1", "p1", id, json(b));
  type T = { id: string; version: number; status: string; evidenceIds: string[]; resolution: string | null };

  it("analyst+ creates tasks; contributors cannot; assignee must be an active member of this project", async () => {
    const w = await world();
    expect((await create(w, "obs1", { title: "x", assigneeId: "obs1" })).status).toBe(403);
    expect((await create(w, "analyst", { title: "x" }, "short")).status).toBe(400);
    expect((await create(w, "analyst", { title: "" })).status).toBe(400);
    for (const bad of ["stranger", "revoked", "rev2"]) expect((await create(w, "analyst", { title: "Check PU-001", assigneeId: bad })).status).toBe(422);
    const ok = await create(w, "analyst", { title: "Check PU-001 opening time", assigneeId: "obs1", dueAt: "2026-12-02T12:00:00+01:00" });
    expect(ok.status).toBe(201);
    expect(body<T>(ok)).toMatchObject({ status: "open", version: 1 });
  });

  it("is idempotent on Idempotency-Key and rejects a different body under the same key", async () => {
    const w = await world();
    const k = key("task");
    const a = await create(w, "analyst", { title: "Same" }, k);
    const b = await create(w, "analyst", { title: "Same" }, k);
    expect(body<T>(b).id).toBe(body<T>(a).id);
    expect([...w.store.docs.keys()].filter((x) => x.includes("/tasks/"))).toHaveLength(1);
    expect((await create(w, "analyst", { title: "Different" }, k)).status).toBe(409);
  });

  it("rejects links to evidence or relationships outside the project", async () => {
    const w = await world();
    expect((await create(w, "analyst", { title: "x", evidenceIds: ["nope"] })).status).toBe(422);
    expect((await create(w, "analyst", { title: "x", relationshipId: "a".repeat(32) })).status).toBe(422);
  });

  it("contributor scope: sees only own assigned tasks and own evidence links; cannot read or edit others'", async () => {
    const w = await world();
    const e1 = await submit(w, "obs1", report("PU-001", "08:30"));
    const e2 = await submit(w, "obs2", report("PU-002", "08:30"));
    const t = body<T>(await create(w, "analyst", { title: "Verify PU-001", assigneeId: "obs1", evidenceIds: [e1, e2] }));
    await create(w, "analyst", { title: "Unassigned task" });
    const list = async (u: string) => body<{ items: T[] }>(await getTasks(w.deps, bearer(u), "o1", "p1", {})).items;
    expect((await list("obs1")).map((x) => x.id)).toEqual([t.id]);
    expect((await list("obs1"))[0]!.evidenceIds).toEqual([e1]); // the link to obs2's evidence is hidden
    expect(await list("obs2")).toEqual([]);
    expect((await list("analyst"))).toHaveLength(2);
    expect(body<T>(await getTaskHandler(w.deps, bearer("analyst"), "o1", "p1", t.id)).evidenceIds).toEqual([e1, e2]);
    expect((await getTaskHandler(w.deps, bearer("obs2"), "o1", "p1", t.id)).status).toBe(404);
    expect((await patch(w, "obs2", t.id, { expectedVersion: 1, status: "in_progress" })).status).toBe(404);
    expect((await getTasks(w.deps, bearer("stranger"), "o1", "p1", {})).status).toBe(404);
    expect((await getTasks(w.deps, bearer("obs1"), "o1", "p1", { status: "bogus" })).status).toBe(400);
  });

  it("AT-14: resolving without a resolution is 422; an assignee submits for review and a reviewer resolves", async () => {
    const w = await world();
    const e1 = await submit(w, "obs1", report("PU-001", "08:30"));
    const t = body<T>(await create(w, "analyst", { title: "Verify", assigneeId: "obs1" }));
    expect((await patch(w, "obs1", t.id, { expectedVersion: 1 })).status).toBe(200); // no-op patch is allowed
    expect((await patch(w, "obs1", t.id, { expectedVersion: 2, status: "resolution_pending" })).status).toBe(422);
    expect((await patch(w, "obs1", t.id, { expectedVersion: 2, status: "in_progress" })).status).toBe(200);
    expect((await patch(w, "obs1", t.id, { expectedVersion: 3, status: "resolved", resolution: "done" })).status).toBe(403);
    expect((await patch(w, "obs1", t.id, { expectedVersion: 3, status: "resolution_pending", resolution: "Visited; it opened at 08:30", claimsNewObservation: true })).status).toBe(422);
    expect((await patch(w, "obs1", t.id, { expectedVersion: 3, status: "resolution_pending", resolution: "Visited; it opened at 08:30", claimsNewObservation: true, evidenceIds: [e1] })).status).toBe(200);
    expect((await patch(w, "rev", t.id, { expectedVersion: 4, status: "resolved", resolution: "" })).status).toBe(422); // an empty string clears the resolution (AT-14)
    expect((await patch(w, "rev", t.id, { expectedVersion: 4, status: "resolved" })).status).toBe(200); // omitting it keeps the submitted resolution
    const final = body<T>(await getTaskHandler(w.deps, bearer("analyst"), "o1", "p1", t.id));
    expect(final).toMatchObject({ status: "resolved", resolution: "Visited; it opened at 08:30", version: 5 });
  });

  it("contributors cannot link someone else's evidence, cannot cancel or reassign; analysts can with a reason", async () => {
    const w = await world();
    const e2 = await submit(w, "obs2", report("PU-002", "08:30"));
    const t = body<T>(await create(w, "analyst", { title: "Verify", assigneeId: "obs1" }));
    expect((await patch(w, "obs1", t.id, { expectedVersion: 1, evidenceIds: [e2] })).status).toBe(422);
    expect((await patch(w, "obs1", t.id, { expectedVersion: 1, status: "cancelled", reason: "x" })).status).toBe(403);
    expect((await patch(w, "obs1", t.id, { expectedVersion: 1, assigneeId: "obs2", reason: "x" })).status).toBe(403);
    expect((await patch(w, "analyst", t.id, { expectedVersion: 1, assigneeId: "obs2" })).status).toBe(422); // reason needed
    expect((await patch(w, "analyst", t.id, { expectedVersion: 1, assigneeId: "revoked", reason: "x" })).status).toBe(422);
    expect((await patch(w, "analyst", t.id, { expectedVersion: 1, assigneeId: "obs2", reason: "Closer to the unit" })).status).toBe(200);
    expect((await patch(w, "analyst", t.id, { expectedVersion: 2, status: "cancelled", reason: "Duplicate task" })).status).toBe(200);
    expect((await patch(w, "analyst", t.id, { expectedVersion: 3, status: "open", reason: "x" })).status).toBe(409); // cancelled is terminal
    const events = [...w.store.docs.keys()].filter((k) => k.includes("/task_events/"));
    expect(events).toHaveLength(3);
  });

  it("requires expectedVersion (428) and rejects stale versions (409)", async () => {
    const w = await world();
    const t = body<T>(await create(w, "analyst", { title: "Verify", assigneeId: "obs1" }));
    expect((await patch(w, "analyst", t.id, { status: "in_progress" })).status).toBe(428);
    expect((await patch(w, "analyst", t.id, { expectedVersion: 1, status: "in_progress" })).status).toBe(200);
    expect((await patch(w, "rev", t.id, { expectedVersion: 1, status: "cancelled", reason: "x" })).status).toBe(409);
  });

  it("task actions are audited without task text; reviewers can read the trail", async () => {
    const w = await world();
    const t = body<T>(await create(w, "analyst", { title: "Very sensitive title", description: "private detail", assigneeId: "obs1" }));
    await patch(w, "obs1", t.id, { expectedVersion: 1, status: "in_progress" });
    const r = await listAudit(w.deps, bearer("rev"), "o1", "p1", {});
    const text = JSON.stringify(r.body);
    expect(text).toContain("task.created");
    expect(text).toContain("task.updated");
    expect(text).not.toContain("Very sensitive");
    expect(text).not.toContain("private detail");
  });
});
