import type { PlanSlot } from "./plan.js";
import { NIGERIAN_STATES } from "@evidencegap/contracts";

/** Any state with fewer expected slots than this is not shown with counts, so a small group cannot be singled out. */
export const MIN_STATE_GROUP = 5;

export interface StateCoverage { state: string; code: string; inPlan: boolean; hidden: boolean; applicable: number | null; received: number | null }

/** A reviewer-confirmed, eligible observation. Eligibility is decided by the caller before it gets here. */
export interface Observation { claimId: string; locationCode: string; eventType: string; eventMs: number }

export interface CoverageResult {
  /** Always shown with the number: coverage is of expected observations, not of the country or of truth. */
  denominatorLabel: string;
  applicable: number;
  received: number;
  /** received / applicable as a percentage with one decimal, or null (display N/A) when nothing is applicable. */
  percent: number | null;
  notAvailableReason: string | null;
  missing: PlanSlot[];
  notApplicable: Array<{ key: string; locationCode: string; eventType: string; reason: string }>;
  locations: { applicable: number; withObservation: number; label: string };
  matchedObservations: number;
  unmatchedObservations: number;
  /** One row per state (37), counts hidden for small groups. Slots without a state are only counted in byStateUnassigned. */
  byState: StateCoverage[];
  byStateUnassigned: number;
}

/**
 * Per-state counts for the tile map. A state with fewer than MIN_STATE_GROUP expected slots has its counts hidden. Because the overall
 * totals are shown too, if exactly one state is hidden and every slot has a state, its counts could be worked out by subtraction, so the
 * smallest shown state is hidden as well.
 */
export function stateCoverage(applicableSlots: PlanSlot[], hit: ReadonlySet<string>): { rows: StateCoverage[]; unassigned: number } {
  const counts = new Map<string, { a: number; r: number }>();
  let unassigned = 0;
  for (const s of applicableSlots) {
    if (!s.state) { unassigned++; continue; }
    const c = counts.get(s.state) ?? { a: 0, r: 0 };
    c.a++; if (hit.has(s.key)) c.r++;
    counts.set(s.state, c);
  }
  const rows: StateCoverage[] = NIGERIAN_STATES.map((st) => {
    const c = counts.get(st.name);
    if (!c) return { state: st.name, code: st.code, inPlan: false, hidden: false, applicable: null, received: null };
    const small = c.a < MIN_STATE_GROUP;
    return { state: st.name, code: st.code, inPlan: true, hidden: small, applicable: small ? null : c.a, received: small ? null : c.r };
  });
  const hiddenInPlan = rows.filter((r) => r.inPlan && r.hidden);
  if (hiddenInPlan.length === 1 && unassigned === 0) {
    const smallest = rows.filter((r) => r.inPlan && !r.hidden).sort((x, y) => x.applicable! - y.applicable!)[0];
    if (smallest) { smallest.hidden = true; smallest.applicable = null; smallest.received = null; }
  }
  return { rows, unassigned };
}

/**
 * Deterministic coverage (docs/DOMAIN.md). received = distinct applicable slots with at least one observation whose
 * location and event match and whose event time lies in [start, end). Duplicates and extra observations never
 * raise the count; observations outside the plan, outside a window, or in a not-applicable slot count as unmatched.
 * Zero applicable slots yields N/A, never 100% or a division by zero.
 */
export function computeCoverage(slots: PlanSlot[], observations: Observation[], opts: { eventType?: string } = {}): CoverageResult {
  const inScope = opts.eventType ? slots.filter((s) => s.eventType === opts.eventType) : slots;
  const applicableSlots = inScope.filter((s) => s.applicable);
  const hit = new Set<string>();
  let matched = 0;
  for (const o of observations) {
    if (opts.eventType && o.eventType !== opts.eventType) continue;
    const slot = applicableSlots.find((s) => s.locationCode === o.locationCode && s.eventType === o.eventType && o.eventMs >= s.startMs && o.eventMs < s.endMs);
    if (slot) { hit.add(slot.key); matched++; }
  }
  const applicable = applicableSlots.length;
  const received = hit.size;
  const locs = new Set(applicableSlots.map((s) => s.locationCode));
  const locsHit = new Set(applicableSlots.filter((s) => hit.has(s.key)).map((s) => s.locationCode));
  const relevant = observations.filter((o) => !opts.eventType || o.eventType === opts.eventType).length;
  return {
    denominatorLabel: "applicable expected slots (location × event × time window)",
    applicable,
    received,
    percent: applicable === 0 ? null : Math.round((received / applicable) * 1000) / 10,
    notAvailableReason: applicable === 0 ? "No applicable expected slots in this plan version" : null,
    missing: applicableSlots.filter((s) => !hit.has(s.key)),
    notApplicable: inScope.filter((s) => !s.applicable).map((s) => ({ key: s.key, locationCode: s.locationCode, eventType: s.eventType, reason: s.exclusionReason ?? "" })),
    locations: { applicable: locs.size, withObservation: locsHit.size, label: "distinct applicable locations with at least one matched observation" },
    matchedObservations: matched,
    unmatchedObservations: relevant - matched,
    ...((): { byState: StateCoverage[]; byStateUnassigned: number } => { const r = stateCoverage(applicableSlots, hit); return { byState: r.rows, byStateUnassigned: r.unassigned }; })(),
  };
}
