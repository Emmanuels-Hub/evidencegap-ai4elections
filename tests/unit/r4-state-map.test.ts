import { describe, expect, it } from "vitest";
import { NIGERIAN_STATES, normaliseState } from "@evidencegap/contracts";
import { MIN_STATE_GROUP, stateCoverage, validatePlan, computeCoverage, type PlanSlot } from "@evidencegap/domain";
import { getCoverageHandler, postPlan, postPlanPreview } from "../../apps/functions/src/http/m2Handlers";
import { makeWorld } from "../helpers/memory";
import { bearer, body, json, key, planRows } from "../helpers/flow";

const slot = (i: number, state: string | null, applicable = true): PlanSlot => ({
  key: `k${i}`, locationCode: `L-${i}`, label: `L-${i}`, eventType: "opening", startsAt: "2030-01-15T06:00:00.000Z", endsAt: "2030-01-15T12:00:00.000Z",
  startMs: 1, endMs: 2, applicable, exclusionReason: applicable ? null : "n/a", state,
});
const many = (state: string | null, n: number, from = 0) => Array.from({ length: n }, (_, i) => slot(from + i, state));

describe("Nigeria state list and tile positions (R4)", () => {
  it("has 36 states plus the FCT, each once, on distinct tiles inside a 9 by 8 grid", () => {
    expect(NIGERIAN_STATES).toHaveLength(37);
    expect(new Set(NIGERIAN_STATES.map((s) => s.code)).size).toBe(37);
    expect(new Set(NIGERIAN_STATES.map((s) => s.name)).size).toBe(37);
    expect(new Set(NIGERIAN_STATES.map((s) => `${s.col},${s.row}`)).size).toBe(37);
    for (const s of NIGERIAN_STATES) { expect(s.col).toBeGreaterThanOrEqual(0); expect(s.col).toBeLessThanOrEqual(8); expect(s.row).toBeGreaterThanOrEqual(0); expect(s.row).toBeLessThanOrEqual(7); }
  });
  it("reads common spellings and refuses everything else", () => {
    expect(normaliseState("Akwa-Ibom")).toBe("Akwa Ibom");
    expect(normaliseState("  cross river STATE ")).toBe("Cross River");
    expect(normaliseState("FCT")).toBe("Federal Capital Territory");
    expect(normaliseState("Abuja")).toBe("Federal Capital Territory");
    expect(normaliseState("Lagos")).toBe("Lagos");
    expect(normaliseState("Atlantis")).toBeNull();
    expect(normaliseState("")).toBeNull();
    expect(normaliseState(5)).toBeNull();
  });
});

describe("plan rows may name a state (R4)", () => {
  const row = (extra: object) => ({ locationCode: "PU-1", eventType: "opening", startsAt: "2030-01-15T06:00:00+01:00", endsAt: "2030-01-15T12:00:00+01:00", ...extra });
  it("accepts and normalises a state, refuses an unknown one, and a state never changes the slot key", () => {
    const ok = validatePlan([row({ state: "kano state" })]);
    expect(ok.errors).toEqual([]);
    expect(ok.slots[0]!.state).toBe("Kano");
    expect(validatePlan([row({})]).slots[0]!.state).toBeNull();
    expect(validatePlan([row({})]).slots[0]!.key).toBe(ok.slots[0]!.key);
    const bad = validatePlan([row({ state: "Atlantis" })]);
    expect(bad.errors).toEqual([{ row: 1, field: "state", message: "not one of the 36 states or the FCT" }]);
  });
});

describe("per-state counts hide small groups (R4)", () => {
  it("shows counts for a state with enough slots and counts only confirmed slots as received", () => {
    const slots = [...many("Kano", 10), ...many("Lagos", 6, 100)];
    const hit = new Set(["k0", "k1", "k2", "k100"]);
    const { rows, unassigned } = stateCoverage(slots, hit);
    expect(unassigned).toBe(0);
    expect(rows.find((r) => r.state === "Kano")).toMatchObject({ inPlan: true, hidden: false, applicable: 10, received: 3 });
    expect(rows.find((r) => r.state === "Lagos")).toMatchObject({ hidden: false, applicable: 6, received: 1 });
    expect(rows.find((r) => r.state === "Oyo")).toMatchObject({ inPlan: false, hidden: false, applicable: null, received: null });
  });
  it(`hides a state with fewer than ${MIN_STATE_GROUP} slots, and also the smallest shown state so the hidden numbers cannot be found by subtraction`, () => {
    const slots = [...many("Kano", 12), ...many("Lagos", 7, 100), ...many("Enugu", 3, 200)];
    const { rows } = stateCoverage(slots, new Set(["k200"]));
    const enugu = rows.find((r) => r.state === "Enugu")!;
    expect(enugu).toMatchObject({ inPlan: true, hidden: true, applicable: null, received: null });
    const lagos = rows.find((r) => r.state === "Lagos")!;
    expect(lagos).toMatchObject({ hidden: true, applicable: null, received: null }); // the smallest shown state goes too
    expect(rows.find((r) => r.state === "Kano")).toMatchObject({ hidden: false, applicable: 12 });
  });
  it("does not need the extra hiding when some slots have no state (the total cannot be subtracted from)", () => {
    const slots = [...many("Kano", 12), ...many("Enugu", 3, 200), ...many(null, 4, 300)];
    const { rows, unassigned } = stateCoverage(slots, new Set());
    expect(unassigned).toBe(4);
    expect(rows.find((r) => r.state === "Kano")).toMatchObject({ hidden: false, applicable: 12 });
  });
  it("leaves not-applicable slots out and agrees with the overall counts when nothing is hidden", () => {
    const slots = [...many("Kano", 8), slot(500, "Kano", false)];
    const cov = computeCoverage(slots, []);
    expect(cov.byState.find((r) => r.state === "Kano")!.applicable).toBe(8);
    expect(cov.applicable).toBe(8);
  });
});

describe("the coverage API returns the per-state view (R4)", () => {
  it("accepts a plan with states, rejects a bad state, and returns hidden and shown states as designed", async () => {
    const w = makeWorld();
    const rows = (n: number, state: string, from: number) => Array.from({ length: n }, (_, i) => ({ ...planRows[0]!, locationCode: `S-${from + i}`, label: `S-${from + i}`, state }));
    expect((await postPlanPreview(w.deps, bearer("admin"), "o1", "p1", json({ slots: [{ ...planRows[0]!, state: "Atlantis" }] }))).status).toBe(200); // preview reports errors in the body
    const bad = await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots: [{ ...planRows[0]!, state: "Atlantis" }], reason: "bad" }), key("plan"));
    expect(bad.status).toBe(422);
    const ok = await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots: [...rows(9, "Kano", 0), ...rows(7, "Lagos", 50), ...rows(2, "Enugu", 90), ...rows(4, "Oyo", 120).map((r) => ({ ...r, state: undefined }))], reason: "states" }), key("plan2"));
    expect(ok.status).toBe(201);
    const cov = body<{ byState: Array<{ state: string; hidden: boolean; applicable: number | null; inPlan: boolean }>; byStateUnassigned: number; byStateMinGroup: number }>(await getCoverageHandler(w.deps, bearer("analyst"), "o1", "p1", {}));
    expect(cov.byStateMinGroup).toBe(5);
    expect(cov.byStateUnassigned).toBe(4);
    expect(cov.byState).toHaveLength(37);
    expect(cov.byState.find((r) => r.state === "Kano")).toMatchObject({ inPlan: true, hidden: false, applicable: 9 });
    expect(cov.byState.find((r) => r.state === "Enugu")).toMatchObject({ inPlan: true, hidden: true, applicable: null });
    expect((await getCoverageHandler(w.deps, bearer("obs1"), "o1", "p1", {})).status).toBe(403); // contributors never see coverage
  });
});
