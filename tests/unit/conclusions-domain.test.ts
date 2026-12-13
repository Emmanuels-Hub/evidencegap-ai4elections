import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canonicalSha256, deterministicLabel, evaluateScope, finalizeLabel, isOutOfScopeText, reviewerLabelAllowed, validatePlan,
  type AtomScope, type ScopedObservation,
} from "@evidencegap/domain";

const sc = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as {
  expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }>;
};
const slots = validatePlan(sc.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }))).slots;
const pu = (n: number) => `PU-${String(n).padStart(3, "0")}`;
const T0830 = Date.parse("2026-12-01T08:30:00+01:00");
const T1020 = Date.parse("2026-12-01T10:20:00+01:00");
const obs = (n: number, ms = T0830, id = `c${n}`): ScopedObservation => ({ claimId: id, evidenceId: `e${n}`, revisionId: `r${n}`, locationCode: pu(n), eventType: "opening", eventMs: ms });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const allAt0830: AtomScope = { quantifier: "all", locations: null, eventType: "opening", timeRule: { op: "at", ms: T0830 }, statedCount: 40 };
const none = new Set<string>();
const label = (scope: AtomScope, o: ScopedObservation[], conflicts = none) => { const f = evaluateScope(scope, slots, o, conflicts); return { f, label: deterministicLabel(scope, f) }; };

describe("conclusion scope evaluation (EG-08)", () => {
  it("AT-09 / C01: 'All 40 opened at 08:30' with 28 matching and 12 missing is insufficient and says why", () => {
    const { f, label: l } = label(allAt0830, range(1, 28).map((n) => obs(n)));
    expect(l).toBe("insufficient");
    expect(f).toMatchObject({ universe: 40, supported: 28, missing: 12, opposed: 0 });
    expect(f.limitations.join(" ")).toMatch(/12 of 40 expected slot\(s\) have no confirmed observation/);
    expect(f.limitations.join(" ")).toMatch(/Missing reports are unknown/);
  });
  it("AT-10 / C08: 20 matching, 8 contrary and 12 missing is mixed, with the gaps kept", () => {
    const o = [...range(1, 20).map((n) => obs(n)), ...range(21, 28).map((n) => obs(n, T1020))];
    const { f, label: l } = label(allAt0830, o);
    expect(l).toBe("mixed");
    expect(f).toMatchObject({ supported: 20, opposed: 8, missing: 12 });
    expect(f.limitations.join(" ")).toMatch(/12 of 40/);
  });
  it("C02: a claim limited to PU-001..PU-028 is supported when all 28 match", () => {
    const listed: AtomScope = { quantifier: "listed", locations: range(1, 28).map(pu), eventType: "opening", timeRule: { op: "at", ms: T0830 }, statedCount: null };
    expect(label(listed, range(1, 28).map((n) => obs(n))).label).toBe("supported");
    expect(label(listed, range(1, 27).map((n) => obs(n))).label).toBe("insufficient"); // one named location unobserved
  });
  it("universal support needs every slot, so 40 of 40 matching is supported but 39 plus a contrary one is not", () => {
    expect(label(allAt0830, range(1, 40).map((n) => obs(n))).label).toBe("supported");
    expect(label(allAt0830, [...range(1, 39).map((n) => obs(n)), obs(40, T1020)]).label).toBe("mixed");
  });
  it("only contrary evidence contradicts; it does not claim absolute falsehood", () => {
    expect(label(allAt0830, range(1, 5).map((n) => obs(n, T1020))).label).toBe("contradicted");
  });
  it("numbers are checked by code: 'All 40' against a 39-slot plan can never be supported", () => {
    const plan39 = validatePlan(sc.expected_slots.slice(0, 39).map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at }))).slots;
    const f = evaluateScope(allAt0830, plan39, range(1, 39).map((n) => obs(n)), none);
    expect(f.statedCountMismatch).toEqual({ stated: 40, actual: 39 });
    expect(deterministicLabel(allAt0830, f)).toBe("insufficient");
    expect(f.limitations.join(" ")).toMatch(/states 40 locations but the plan has 39/);
  });
  it("a named location outside the plan blocks 'supported' and is reported", () => {
    const listed: AtomScope = { quantifier: "listed", locations: ["PU-001", "ZZ-999"], eventType: "opening", timeRule: null, statedCount: null };
    const { f, label: l } = label(listed, [obs(1)]);
    expect(l).toBe("insufficient");
    expect(f.perSlot.find((s) => s.locationCode === "ZZ-999")?.status).toBe("not_in_plan");
  });
  it("existential claims need one clean supporting slot and do not generalise", () => {
    const any: AtomScope = { quantifier: "any", locations: null, eventType: "opening", timeRule: { op: "at", ms: T0830 }, statedCount: null };
    expect(label(any, [obs(1)]).label).toBe("supported");
    expect(label(any, []).label).toBe("insufficient");
    expect(label(any, [obs(1, T1020)]).label).toBe("insufficient"); // 39 slots unobserved: unknown, not contradicted
    expect(label(any, range(1, 40).map((n) => obs(n, T1020))).label).toBe("contradicted"); // every slot observed, none match
  });
  it("time rules: at / not_after / not_before", () => {
    const rule = (op: "at" | "not_after" | "not_before", ms: number): AtomScope => ({ quantifier: "listed", locations: ["PU-001"], eventType: "opening", timeRule: { op, ms }, statedCount: null });
    expect(label(rule("not_after", Date.parse("2026-12-01T09:00:00+01:00")), [obs(1)]).label).toBe("supported");
    expect(label(rule("not_after", Date.parse("2026-12-01T08:00:00+01:00")), [obs(1)]).label).toBe("contradicted");
    expect(label(rule("not_before", Date.parse("2026-12-01T08:00:00+01:00")), [obs(1)]).label).toBe("supported");
    expect(label(rule("at", T0830), [obs(1, T0830 + 59_000)]).label).toBe("supported"); // same minute
    expect(label(rule("at", T0830), [obs(1, T0830 + 60_000)]).label).toBe("contradicted");
  });
  it("an unresolved contradiction suggestion on an observation blocks clean support", () => {
    const listed: AtomScope = { quantifier: "listed", locations: ["PU-001"], eventType: "opening", timeRule: { op: "at", ms: T0830 }, statedCount: null };
    const { f, label: l } = label(listed, [obs(1)], new Set(["c1"]));
    expect(f.conflicted).toBe(1);
    expect(l).toBe("mixed");
    expect(f.limitations.join(" ")).toMatch(/conflicting or unresolved-contradiction/);
  });
  it("two observations that disagree in one slot make it conflicted, not supported", () => {
    const listed: AtomScope = { quantifier: "listed", locations: ["PU-001"], eventType: "opening", timeRule: { op: "at", ms: T0830 }, statedCount: null };
    expect(label(listed, [obs(1, T0830, "a"), obs(1, T1020, "b")]).label).toBe("mixed");
  });
  it("zero applicable slots in scope is insufficient with a limitation", () => {
    const f = evaluateScope({ ...allAt0830, eventType: "closing" }, slots, [], none);
    expect(f.universe).toBe(0);
    expect(deterministicLabel({ ...allAt0830, eventType: "closing" }, f)).toBe("insufficient");
    expect(f.limitations.join(" ")).toMatch(/No applicable expected slots/);
  });
});

describe("label finalisation: the evidence rules outrank the model", () => {
  const scope = allAt0830;
  const facts28 = evaluateScope(scope, slots, range(1, 28).map((n) => obs(n)), none);
  it("a model that says 'supported' for 28/40 is overridden and the override is recorded", () => {
    const r = finalizeLabel("All 40 opened at 08:30", "supported", scope, facts28);
    expect(r).toMatchObject({ label: "insufficient", aiLabel: "supported", overridden: true });
    expect(r.notes.join(" ")).toMatch(/model proposed "supported"/);
  });
  it("C09: claims about winners, fraud or validity are out of scope whatever the model says", () => {
    for (const t of ["Candidate A officially won the election.", "The count was rigged.", "Ballots were stuffed at PU-001: ballot stuffing occurred.", "The election was free and fair.", "The results are valid."]) {
      expect(isOutOfScopeText(t)).toBe(true);
      expect(finalizeLabel(t, "supported", scope, facts28).label).toBe("out_of_scope");
    }
    expect(isOutOfScopeText("PU-001 opened at 08:30.")).toBe(false);
  });
  it("a claim with no checkable scope cannot be supported, contradicted or mixed by the model", () => {
    for (const ai of ["supported", "contradicted", "mixed"] as const) expect(finalizeLabel("Voters were calm.", ai, null, null).label).toBe("insufficient");
    expect(finalizeLabel("Voters were calm.", "out_of_scope", null, null).label).toBe("out_of_scope");
    expect(finalizeLabel("Voters were calm.", null, null, null).overridden).toBe(false);
  });
  it("a reviewer may be more cautious than the rules but never certify 'supported' beyond them", () => {
    expect(reviewerLabelAllowed("supported", "insufficient")).toBe(false);
    expect(reviewerLabelAllowed("supported", "supported")).toBe(true);
    expect(reviewerLabelAllowed("insufficient", "supported")).toBe(true);
    expect(reviewerLabelAllowed("mixed", "insufficient")).toBe(true);
  });
  it("canonical hashing ignores key order", () => {
    expect(canonicalSha256({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalSha256({ a: [2, { c: 2, d: 1 }], b: 1 }));
    expect(canonicalSha256({ a: 1 })).not.toBe(canonicalSha256({ a: 2 }));
  });
});
