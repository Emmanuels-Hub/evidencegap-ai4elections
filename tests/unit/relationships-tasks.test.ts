import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  classifyPair, decideTaskUpdate, generateCandidates, relationshipId, textSimilarity, validatePlan,
  type ClaimFacts, type TaskState,
} from "@evidencegap/domain";

const plan = validatePlan([
  { locationCode: "PU-001", eventType: "opening", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
  { locationCode: "PU-001", eventType: "queue", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T17:00:00+01:00" },
  { locationCode: "PU-002", eventType: "opening", startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
]).slots;
const t = (hhmm: string) => Date.parse(`2026-12-01T${hhmm}:00+01:00`);
let n = 0;
const claim = (over: Partial<ClaimFacts> = {}): ClaimFacts => ({
  claimId: `c${++n}`, evidenceId: `e${n}`, state: "accepted", quote: `Unique report text number ${n} about something else entirely ${n * 7}.`,
  locationCode: "PU-001", eventType: "opening", eventMs: t("08:30"), ...over,
});

describe("contradiction suggestions are constrained by location, event, scope and time (EG-06)", () => {
  it("C03 / AT-06: same opening event at 08:30 and 10:20 is a POSSIBLE contradiction with both claims cited", () => {
    const r = classifyPair(claim({ eventMs: t("08:30") }), claim({ eventMs: t("10:20") }), plan);
    expect(r?.kind).toBe("possible_contradiction");
    expect(r?.reason).toMatch(/110 minutes apart/);
    expect(r?.reason).toMatch(/reviewer must decide/);
  });
  it("C04 / AT-05: short queue at 09:00 and long queue at 12:00 are never flagged, even inside one expected window", () => {
    const a = claim({ eventType: "queue", eventMs: t("09:00") }), b = claim({ eventType: "queue", eventMs: t("12:00") });
    expect(classifyPair(a, b, plan)).toBeNull();
    expect(classifyPair(claim({ eventType: "queue", eventMs: t("09:00") }), claim({ eventType: "queue", eventMs: t("09:00") }), plan)).toBeNull();
  });
  it("C05: different locations never conflict", () => {
    expect(classifyPair(claim({ eventMs: t("08:30") }), claim({ locationCode: "PU-002", eventMs: t("10:20") }), plan)).toBeNull();
  });
  it("different events, or times in different windows, never conflict", () => {
    expect(classifyPair(claim(), claim({ eventType: "closing" }), plan)).toBeNull();
    expect(classifyPair(claim({ eventMs: t("08:30") }), claim({ eventMs: t("13:00") }), plan)).toBeNull(); // 13:00 is outside the opening window
  });
  it("needs both claims reviewer-confirmed, different evidence and complete structure", () => {
    expect(classifyPair(claim({ state: "proposed" }), claim({ eventMs: t("10:20") }), plan)).toBeNull();
    const a = claim();
    expect(classifyPair(a, { ...claim({ eventMs: t("10:20") }), evidenceId: a.evidenceId }, plan)).toBeNull();
    expect(classifyPair(claim({ eventMs: null }), claim({ eventMs: t("10:20") }), plan)).toBeNull();
  });
  it("agreeing times within tolerance are 'corroborates' (agreement, not independence); within 15 min is not a conflict", () => {
    const r = classifyPair(claim({ eventMs: t("08:30") }), claim({ eventMs: t("08:40") }), plan);
    expect(r?.kind).toBe("corroborates");
    expect(r?.reason).toMatch(/not independence or verification/);
    expect(classifyPair(claim({ eventMs: t("08:30") }), claim({ eventMs: t("08:45") }), plan)?.kind).toBe("corroborates"); // exactly 15 min
    expect(classifyPair(claim({ eventMs: t("08:30") }), claim({ eventMs: t("08:46") }), plan)?.kind).toBe("possible_contradiction");
  });
});

describe("duplicate and shared-origin suggestions never assert independence (EG-05, AT-18)", () => {
  const base = "At polling unit PU-001 voting opened at 08:30 and the queue was orderly with about 40 voters present";
  it("near-identical wording in different uploads is a possible duplicate, not proof", () => {
    const r = classifyPair(claim({ quote: base }), claim({ quote: base + "." }), plan);
    expect(r?.kind).toBe("possible_duplicate");
    expect(r?.reason).toMatch(/origin is not established/);
  });
  it("similar wording is shared_origin as a review signal with independence left unknown", () => {
    const r = classifyPair(claim({ quote: base, eventMs: null }), claim({ quote: base.replace("voters present", "people waiting"), eventMs: null }), plan);
    expect(r?.similarity).toBeGreaterThanOrEqual(0.6);
    expect(r?.similarity).toBeLessThan(0.9);
    expect(r?.kind).toBe("shared_origin");
    expect(r?.reason).toMatch(/independence remains unknown/);
  });
  it("similar wording at different locations is not related (templated reports)", () => {
    expect(classifyPair(claim({ quote: base }), claim({ quote: base.replace("PU-001", "PU-002"), locationCode: "PU-002" }), plan)).toBeNull();
  });
  it("twenty paraphrases of one report yield possible relationships only, never twenty independent sources", () => {
    const claims = Array.from({ length: 20 }, (_, i) => claim({ quote: `${base} report ${i}`, eventMs: t("08:30") }));
    const { candidates, truncated } = generateCandidates(claims, plan);
    expect(candidates.length).toBeGreaterThan(0);
    expect(truncated).toBe(false);
    expect(candidates.every((c) => ["possible_duplicate", "shared_origin"].includes(c.kind))).toBe(true);
    expect(candidates.every((c) => c.similarity !== null && c.similarity >= 0.6)).toBe(true);
  });
  it("the 28 templated synthetic reports (different polling units) produce no suggestions at all", () => {
    const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as { evidence: Array<{ id: string; location_id: string; text: string; event_time: string }> };
    const slots = validatePlan(JSON.parse(readFileSync("fixtures/scenario.json", "utf8")).expected_slots.map((s: Record<string, string>) => ({ locationCode: s["location_id"], eventType: s["event_type"], startsAt: s["starts_at"], endsAt: s["ends_at"] }))).slots;
    const claims: ClaimFacts[] = scenario.evidence.map((e) => ({ claimId: "c-" + e.id, evidenceId: e.id, state: "accepted", quote: e.text, locationCode: e.location_id, eventType: "opening", eventMs: Date.parse(e.event_time) }));
    expect(generateCandidates(claims, slots).candidates).toEqual([]);
  });
  it("generation is deterministic, capped and ids are symmetric", () => {
    const claims = Array.from({ length: 30 }, (_, i) => claim({ quote: `${base} report ${i}` }));
    const a = generateCandidates(claims, plan), b = generateCandidates([...claims].reverse(), plan);
    expect(a.candidates.map((c) => c.id)).toEqual(b.candidates.map((c) => c.id));
    expect(a.candidates.length).toBeLessThanOrEqual(200);
    expect(a.truncated).toBe(true);
    expect(relationshipId("shared_origin", "x", "y")).toBe(relationshipId("shared_origin", "y", "x"));
    expect(relationshipId("shared_origin", "x", "y")).not.toBe(relationshipId("possible_duplicate", "x", "y"));
  });
  it("textSimilarity basics", () => {
    expect(textSimilarity("a b c d", "a b c d")).toBe(1);
    expect(textSimilarity("one two three four", "five six seven eight")).toBe(0);
    expect(textSimilarity("", "x y z")).toBe(0);
  });
});

describe("verification task state machine (EG-09, AT-14)", () => {
  const task = (over: Partial<TaskState> = {}): TaskState => ({ status: "open", assigneeId: "obs", resolution: null, evidenceIds: [], ...over });
  const run = (role: "contributor" | "analyst" | "reviewer" | "admin", actorId: string, patch: object, st: Partial<TaskState> = {}) =>
    decideTaskUpdate({ role, actorId, task: task(st), patch });

  it("AT-14: resolving without a resolution is 422", () => {
    expect(run("reviewer", "rev", { status: "resolved" })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("reviewer", "rev", { status: "resolved", resolution: "   " })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("contributor", "obs", { status: "resolution_pending" })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("reviewer", "rev", { status: "resolved", resolution: "Confirmed by phone call log" })).toMatchObject({ ok: true, status: "resolved" });
  });
  it("assigned contributor can start and submit a resolution, but not resolve, cancel, reassign or edit other fields", () => {
    expect(run("contributor", "obs", { status: "in_progress" })).toMatchObject({ ok: true });
    expect(run("contributor", "obs", { status: "resolution_pending", resolution: "I visited the unit; it was open" })).toMatchObject({ ok: true, status: "resolution_pending" });
    expect(run("contributor", "obs", { status: "resolved", resolution: "done" })).toMatchObject({ ok: false, httpStatus: 403 });
    expect(run("contributor", "obs", { status: "cancelled", reason: "x" })).toMatchObject({ ok: false, httpStatus: 403 });
    expect(run("contributor", "obs", { assigneeId: "other", reason: "x" })).toMatchObject({ ok: false, httpStatus: 403 });
  });
  it("another contributor, or an unassigned task, is off limits to contributors", () => {
    expect(run("contributor", "intruder", { status: "in_progress" })).toMatchObject({ ok: false, httpStatus: 403 });
    expect(run("contributor", "obs", { status: "in_progress" }, { assigneeId: null })).toMatchObject({ ok: false, httpStatus: 403 });
  });
  it("only a reviewer can resolve; an analyst submits for review; a reviewer can return a resolution with a reason", () => {
    expect(run("analyst", "an", { status: "resolved", resolution: "r" })).toMatchObject({ ok: false, httpStatus: 403 });
    expect(run("analyst", "an", { status: "resolution_pending", resolution: "r" })).toMatchObject({ ok: true });
    expect(run("reviewer", "rev", { status: "in_progress" }, { status: "resolution_pending", resolution: "r" })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("reviewer", "rev", { status: "in_progress", reason: "Evidence insufficient" }, { status: "resolution_pending", resolution: "r" })).toMatchObject({ ok: true });
  });
  it("cancel, reassign and reopen need analyst+ and a reason; cancelled is terminal", () => {
    expect(run("analyst", "an", { status: "cancelled" })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("analyst", "an", { status: "cancelled", reason: "Duplicate task" })).toMatchObject({ ok: true, status: "cancelled" });
    expect(run("analyst", "an", { assigneeId: "x" })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("analyst", "an", { assigneeId: "x", reason: "Handover" })).toMatchObject({ ok: true, assigneeId: "x" });
    expect(run("analyst", "an", { status: "open" }, { status: "resolved", resolution: "r" })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("analyst", "an", { status: "open", reason: "New information" }, { status: "resolved", resolution: "r" })).toMatchObject({ ok: true, status: "open" });
    expect(run("admin", "ad", { status: "open", reason: "x" }, { status: "cancelled" })).toMatchObject({ ok: false, httpStatus: 409 });
  });
  it("a resolution that reports a newly observed fact needs linked evidence", () => {
    expect(run("analyst", "an", { status: "resolution_pending", resolution: "Saw it", claimsNewObservation: true })).toMatchObject({ ok: false, httpStatus: 422 });
    expect(run("analyst", "an", { status: "resolution_pending", resolution: "Saw it", claimsNewObservation: true, evidenceIds: ["e1"] })).toMatchObject({ ok: true });
  });
  it("rejects invalid transitions and edits to resolved tasks", () => {
    expect(run("reviewer", "rev", { status: "open" }, { status: "in_progress" })).toMatchObject({ ok: false, httpStatus: 409 });
    expect(run("reviewer", "rev", { status: "resolved", resolution: "again" }, { status: "resolved", resolution: "r" })).toMatchObject({ ok: false, httpStatus: 409 });
  });
});
