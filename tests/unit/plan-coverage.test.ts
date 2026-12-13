import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeCoverage, parsePlanCsv, validatePlan, MAX_SLOTS, type Observation } from "@evidencegap/domain";

const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as {
  expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }>;
  evidence: Array<{ id: string; location_id: string; event_time: string; claim_confirmed: boolean; eligibility: string }>;
  expected: { covered: number; applicable: number; missing: number; coverage_percent: number };
};
const rows = scenario.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }));
const obs = (loc: string, t: string, event = "opening"): Observation => ({ claimId: `c-${loc}-${t}`, locationCode: loc, eventType: event, eventMs: Date.parse(t) });

describe("plan validation (EG-02)", () => {
  it("accepts the synthetic 40-slot fixture", () => {
    const { errors, slots } = validatePlan(rows);
    expect(errors).toEqual([]);
    expect(slots).toHaveLength(40);
  });
  it("rejects duplicate (location, event, window) and reports the first row", () => {
    const { errors } = validatePlan([rows[0], rows[1], rows[0]]);
    expect(errors).toEqual([{ row: 3, field: "locationCode", message: "duplicate of row 1 (same location, event and window)" }]);
  });
  it("same location and event with a different window is a different slot", () => {
    const a = rows[0]!;
    const { errors, slots } = validatePlan([a, { ...a, startsAt: "2026-12-01T13:00:00+01:00", endsAt: "2026-12-01T17:00:00+01:00" }]);
    expect(errors).toEqual([]);
    expect(slots).toHaveLength(2);
  });
  it("requires explicit UTC offsets, ordered windows, valid codes and a reason for not-applicable slots", () => {
    const base = rows[0]!;
    const bad = validatePlan([
      { ...base, startsAt: "2026-12-01T08:00:00" },
      { ...base, endsAt: base.startsAt },
      { ...base, locationCode: "has space" },
      { ...base, eventType: "Opening" },
      { ...base, applicable: false },
      { ...base, applicable: "maybe" },
    ]).errors;
    expect(bad.map((e) => [e.row, e.field])).toEqual([[1, "startsAt"], [2, "endsAt"], [3, "locationCode"], [4, "eventType"], [5, "exclusionReason"], [6, "applicable"]]);
  });
  it("rejects empty and oversized plans", () => {
    expect(validatePlan([]).errors[0]).toMatchObject({ field: "slots" });
    const many = Array.from({ length: MAX_SLOTS + 1 }, (_, i) => ({ ...rows[0]!, locationCode: `L${i}` }));
    expect(validatePlan(many).errors.some((e) => e.message.includes("more than"))).toBe(true);
  });
  it("normalises equivalent instants to the same slot key across offsets", () => {
    const a = validatePlan([{ ...rows[0]!, startsAt: "2026-12-01T08:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" }]).slots[0]!;
    const b = validatePlan([{ ...rows[0]!, startsAt: "2026-12-01T07:00:00Z", endsAt: "2026-12-01T11:00:00Z" }]).slots[0]!;
    expect(a.key).toBe(b.key);
  });
});

describe("CSV import", () => {
  it("parses quoted fields, CRLF and BOM", () => {
    const csv = '﻿locationCode,label,eventType,startsAt,endsAt,applicable,exclusionReason\r\nPU-1,"Hall, North",opening,2026-12-01T08:00:00+01:00,2026-12-01T12:00:00+01:00,true,\r\nPU-2,"He said ""hi""",opening,2026-12-01T08:00:00+01:00,2026-12-01T12:00:00+01:00,false,"Flooded, closed"\r\n';
    const { rows: r, errors } = parsePlanCsv(csv);
    expect(errors).toEqual([]);
    expect(r[0]).toMatchObject({ label: "Hall, North" });
    expect(r[1]).toMatchObject({ label: 'He said "hi"', exclusionReason: "Flooded, closed" });
    const v = validatePlan(r);
    expect(v.errors).toEqual([]);
    expect(v.slots[1]).toMatchObject({ applicable: false, exclusionReason: "Flooded, closed" });
  });
  it("rejects unknown or missing columns and unterminated quotes", () => {
    expect(parsePlanCsv("locationCode,evil\nx,y").errors.map((e) => e.field)).toContain("evil");
    expect(parsePlanCsv("locationCode,eventType\nx,y").errors.map((e) => e.field)).toEqual(expect.arrayContaining(["startsAt", "endsAt"]));
    expect(parsePlanCsv('locationCode,eventType,startsAt,endsAt\n"x,y,z,w').errors[0]).toMatchObject({ field: "csv" });
  });
});

describe("coverage (EG-07, AT-07/08/19)", () => {
  const { slots } = validatePlan(rows);

  it("synthetic fixture: 28 of 40 applicable slots covered, 12 missing, 70%", () => {
    const observations = scenario.evidence.filter((e) => e.claim_confirmed && e.eligibility === "active").map((e) => obs(e.location_id, e.event_time));
    const c = computeCoverage(slots, observations);
    expect({ covered: c.received, applicable: c.applicable, missing: c.missing.length, percent: c.percent }).toEqual({
      covered: scenario.expected.covered, applicable: scenario.expected.applicable, missing: scenario.expected.missing, percent: scenario.expected.coverage_percent,
    });
    expect(c.missing.map((m) => m.locationCode)).toEqual(Array.from({ length: 12 }, (_, i) => `PU-${String(29 + i).padStart(3, "0")}`));
    expect(c.denominatorLabel).toMatch(/applicable expected slots/);
    expect(c.locations).toMatchObject({ applicable: 40, withObservation: 28 });
  });
  it("duplicates and extra observations never raise the count (distinct slots)", () => {
    const one = obs("PU-001", "2026-12-01T08:30:00+01:00");
    const c = computeCoverage(slots, [one, { ...one, claimId: "other" }, obs("PU-001", "2026-12-01T09:00:00+01:00")]);
    expect(c.received).toBe(1);
    expect(c.matchedObservations).toBe(3);
  });
  it("observations outside the window, event or plan are unmatched and contribute zero", () => {
    const c = computeCoverage(slots, [
      obs("PU-001", "2026-12-01T07:59:59+01:00"), // before window
      obs("PU-001", "2026-12-01T12:00:00+01:00"), // end is exclusive
      obs("PU-001", "2026-12-01T08:30:00+01:00", "closing"), // different event
      obs("NOPE-1", "2026-12-01T08:30:00+01:00"), // not in plan
    ]);
    expect(c.received).toBe(0);
    expect(c.unmatchedObservations).toBe(4);
    expect(c.percent).toBe(0);
  });
  it("zero applicable slots is N/A with a reason, never 100% or a division by zero (AT-08)", () => {
    const allNa = validatePlan(rows.map((r) => ({ ...r, applicable: false, exclusionReason: "Election postponed" }))).slots;
    const c = computeCoverage(allNa, [obs("PU-001", "2026-12-01T08:30:00+01:00")]);
    expect(c.applicable).toBe(0);
    expect(c.percent).toBeNull();
    expect(c.notAvailableReason).toMatch(/No applicable/);
    expect(c.notApplicable).toHaveLength(40);
    expect(computeCoverage([], []).percent).toBeNull();
  });
  it("a not-applicable slot leaves the denominator but stays visible with its reason (AT-19)", () => {
    const withExclusion = validatePlan(rows.map((r, i) => (i === 39 ? { ...r, applicable: false, exclusionReason: "Polling unit flooded" } : r))).slots;
    const observations = scenario.evidence.map((e) => obs(e.location_id, e.event_time));
    const before = computeCoverage(slots, observations);
    const after = computeCoverage(withExclusion, observations);
    expect(before).toMatchObject({ received: 28, applicable: 40 });
    expect(after).toMatchObject({ received: 28, applicable: 39, percent: 71.8 });
    expect(after.notApplicable).toEqual([expect.objectContaining({ locationCode: "PU-040", reason: "Polling unit flooded" })]);
    expect(after.missing).toHaveLength(11);
  });
  it("an observation inside a not-applicable slot does not count", () => {
    const na = validatePlan([{ ...rows[0]!, applicable: false, exclusionReason: "closed" }, rows[1]]).slots;
    const c = computeCoverage(na, [obs("PU-001", "2026-12-01T08:30:00+01:00")]);
    expect(c).toMatchObject({ applicable: 1, received: 0, unmatchedObservations: 1 });
  });
  it("filters by event type and reports the denominator for that event only", () => {
    const two = validatePlan([rows[0], { ...rows[0]!, eventType: "closing", startsAt: "2026-12-01T17:00:00+01:00", endsAt: "2026-12-01T18:00:00+01:00" }]).slots;
    const c = computeCoverage(two, [obs("PU-001", "2026-12-01T08:30:00+01:00")], { eventType: "closing" });
    expect(c).toMatchObject({ applicable: 1, received: 0 });
  });
});
