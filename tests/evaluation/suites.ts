import { readFileSync } from "node:fs";
import { AssessOutputSchema, SplitOutputSchema } from "@evidencegap/contracts";
import {
  classifyPair, computeCoverage, evaluateScope, finalizeLabel, validatePlan, type AtomScope, type ClaimFacts, type Label, type PlanSlot, type ScopedObservation,
} from "@evidencegap/domain";
import { extractClaimsChecked } from "../../apps/functions/src/providers/extract";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { ConclusionCase, CoverageCase, ExtractionCase, RelationshipCase, inputOf, FORBIDDEN_INPUT_KEYS, type Dataset } from "./datasets";
import { classMetrics, percentile, ratio } from "./metrics";

const DATE = "2026-12-01";
const ms = (hhmm: string, off = "+01:00") => Date.parse(`${DATE}T${hhmm}:00${off}`);
const pu = (n: number) => `PU-${String(n).padStart(3, "0")}`;
const LABELS = ["supported", "contradicted", "mixed", "insufficient", "out_of_scope"] as const;
export const REL_LABELS = ["possible_contradiction", "corroborates", "possible_duplicate", "shared_origin", "none"] as const;

const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as { expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }> };
const demoRows = scenario.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }));
const must = (rows: unknown[]) => { const v = validatePlan(rows); if (v.errors.length) throw new Error("eval plan invalid: " + JSON.stringify(v.errors)); return v.slots; };

export function buildPlan(kind: string): PlanSlot[] {
  switch (kind) {
    case "demo40": return must(demoRows);
    case "allNA": return must(demoRows.map((r) => ({ ...r, applicable: false, exclusionReason: "postponed" })));
    case "closingOnly": return must(demoRows.map((r) => ({ ...r, eventType: "closing", startsAt: `${DATE}T17:00:00+01:00`, endsAt: `${DATE}T20:00:00+01:00` })));
    case "demo40-PU040-NA": return must(demoRows.map((r) => (r.locationCode === "PU-040" ? { ...r, applicable: false, exclusionReason: "flooded" } : r)));
    case "demo40-PU001-NA": return must(demoRows.map((r) => (r.locationCode === "PU-001" ? { ...r, applicable: false, exclusionReason: "flooded" } : r)));
    case "twoEvents": return must([1, 2, 3].flatMap((n) => [
      { locationCode: pu(n), eventType: "opening", startsAt: `${DATE}T08:00:00+01:00`, endsAt: `${DATE}T12:00:00+01:00` },
      { locationCode: pu(n), eventType: "closing", startsAt: `${DATE}T17:00:00+01:00`, endsAt: `${DATE}T20:00:00+01:00` },
    ]));
    default: throw new Error("unknown plan " + kind);
  }
}

export function buildWorld(world: Array<[number, number, string]>, extra: Array<{ loc: string; t: string }> = []): ScopedObservation[] {
  const out: ScopedObservation[] = [];
  let k = 0;
  for (const [from, to, t] of world) for (let n = from; n <= to; n++) { k++; out.push({ claimId: `c${k}`, evidenceId: `e${k}`, revisionId: `r${k}`, locationCode: pu(n), eventType: "opening", eventMs: ms(t) }); }
  for (const e of extra) { k++; out.push({ claimId: `c${k}`, evidenceId: `e${k}`, revisionId: `r${k}`, locationCode: e.loc, eventType: "opening", eventMs: ms(e.t) }); }
  return out;
}

export interface CaseResult { id: string; family: string; split: "dev" | "holdout"; pass: boolean; expected: string; got: string; ms: number; critical?: boolean; adversarial?: boolean; note?: string | undefined }
const timed = async <T>(fn: () => Promise<T> | T): Promise<[T, number]> => { const t0 = performance.now(); const r = await fn(); return [r, performance.now() - t0]; };
const lat = (rs: CaseResult[]) => ({ p50: percentile(rs.map((r) => r.ms), 50), p95: percentile(rs.map((r) => r.ms), 95), n: rs.length });
const dist = (rs: CaseResult[]) => ({ all: rs.filter((r) => r.pass).length / Math.max(1, rs.length), dev: ratio(rs.filter((r) => r.split === "dev" && r.pass).length, rs.filter((r) => r.split === "dev").length), holdout: ratio(rs.filter((r) => r.split === "holdout" && r.pass).length, rs.filter((r) => r.split === "holdout").length) });

/** Throws if the object handed to a system contains anything but inputs (gold leakage guard). */
export function assertNoLeak(input: Record<string, unknown>): void {
  for (const k of FORBIDDEN_INPUT_KEYS) if (k in input) throw new Error(`gold/metadata key "${k}" reached the system under test`);
}

/* ---------------------------------------------------------------- extraction */

export interface ExtractionSuite {
  results: CaseResult[]; latency: ReturnType<typeof lat>; passRate: ReturnType<typeof dist>;
  goldClaims: number; predictedClaims: number; matched: number; claimRecall: number | null; claimPrecision: number | null; overExtracted: number;
  fields: Record<"locationCode" | "eventType" | "eventTime", { goldNonNull: number; exact: number; wrong: number; missing: number; spurious: number }>;
  fabricatedTimes: number; fabricated: string[];
}

export async function runExtraction(cases: ExtractionCase[]): Promise<ExtractionSuite> {
  const provider = new MockProvider();
  const results: CaseResult[] = [];
  let goldClaims = 0, predictedClaims = 0, matched = 0;
  const fields = { locationCode: { goldNonNull: 0, exact: 0, wrong: 0, missing: 0, spurious: 0 }, eventType: { goldNonNull: 0, exact: 0, wrong: 0, missing: 0, spurious: 0 }, eventTime: { goldNonNull: 0, exact: 0, wrong: 0, missing: 0, spurious: 0 } };
  const fabricated: string[] = [];
  for (const c of cases) {
    const input = inputOf(c); assertNoLeak(input);
    const [out, t] = await timed(() => extractClaimsChecked(provider, input.text));
    const predicted = out.claims;
    predictedClaims += predicted.length; goldClaims += c.gold.length;
    const used = new Set<number>();
    let allFieldsRight = true;
    for (const g of c.gold) {
      const i = predicted.findIndex((p, idx) => !used.has(idx) && p.quote === g.quote);
      if (i < 0) { allFieldsRight = false; for (const f of ["locationCode", "eventType", "eventTime"] as const) if (g[f] !== null) { fields[f].goldNonNull++; fields[f].missing++; } continue; }
      used.add(i); matched++;
      const p = predicted[i]!.structured;
      for (const f of ["locationCode", "eventType", "eventTime"] as const) {
        if (g[f] !== null) fields[f].goldNonNull++;
        if (p[f] === g[f]) { if (g[f] !== null) fields[f].exact++; continue; }
        allFieldsRight = false;
        if (p[f] === null) fields[f].missing++;
        else if (g[f] === null) { fields[f].spurious++; if (f === "eventTime") fabricated.push(`${c.id}: stated no usable time but extracted ${p[f]}`); }
        else fields[f].wrong++;
      }
    }
    // Over-extraction: predicted claims that match no gold claim.
    const over = predicted.filter((_, idx) => !used.has(idx));
    // A spurious claim carrying an event time is also a fabrication risk.
    for (const o of over) if (o.structured.eventTime !== null) fabricated.push(`${c.id}: non-claim sentence given event time ${o.structured.eventTime}`);
    const pass = allFieldsRight && used.size === c.gold.length && over.length === 0;
    results.push({ id: c.id, family: c.family, split: c.split, pass, ms: t, expected: `${c.gold.length} claim(s)`, got: `${predicted.length} claim(s): ${predicted.map((p) => `${p.structured.locationCode ?? "-"}/${p.structured.eventType ?? "-"}/${p.structured.eventTime ?? "-"}`).join("; ") || "none"}`, note: over.length ? `${over.length} over-extracted` : undefined });
  }
  const overExtracted = predictedClaims - matched;
  return {
    results, latency: lat(results), passRate: dist(results), goldClaims, predictedClaims, matched, overExtracted,
    claimRecall: ratio(matched, goldClaims), claimPrecision: ratio(matched, predictedClaims), fields, fabricatedTimes: fabricated.length, fabricated,
  };
}

/* ---------------------------------------------------------------- relationships */

export interface RelationshipSuite {
  results: CaseResult[]; latency: ReturnType<typeof lat>; metrics: ReturnType<typeof classMetrics>;
  contradiction: { tp: number; fp: number; fn: number; precision: number | null; recall: number | null; n: number; goldPositives: number };
  nonOverlappingTimeFalsePositives: string[]; duplicatePrecision: number | null;
}

export async function runRelationships(cases: RelationshipCase[]): Promise<RelationshipSuite> {
  const slots = buildPlan("demo40");
  const results: CaseResult[] = [];
  const pairs: Array<{ gold: string; got: string }> = [];
  const nonOverlap: string[] = [];
  const facts = (s: RelationshipCase["a"], n: number): ClaimFacts => ({ claimId: `c${n}`, evidenceId: s.e, state: s.s, quote: s.q, locationCode: s.loc, eventType: s.ev, eventMs: s.t ? ms(s.t) : null });
  for (const c of cases) {
    const input = inputOf(c); assertNoLeak(input);
    const [r, t] = await timed(() => classifyPair(facts(input.a, 1), facts(input.b, 2), slots));
    const got = r?.kind ?? "none";
    pairs.push({ gold: c.gold, got });
    if (got === "possible_contradiction" && c.gold === "none" && ["state-event", "different-window", "different-location", "different-event"].includes(c.family)) nonOverlap.push(c.id);
    results.push({ id: c.id, family: c.family, split: c.split, pass: got === c.gold, ms: t, expected: c.gold, got });
  }
  const m = classMetrics(REL_LABELS, pairs);
  const tp = pairs.filter((p) => p.gold === "possible_contradiction" && p.got === "possible_contradiction").length;
  const fp = pairs.filter((p) => p.gold !== "possible_contradiction" && p.got === "possible_contradiction").length;
  const fn = pairs.filter((p) => p.gold === "possible_contradiction" && p.got !== "possible_contradiction").length;
  const dupPred = pairs.filter((p) => p.got === "possible_duplicate");
  return {
    results, latency: lat(results), metrics: m,
    contradiction: { tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), n: pairs.length, goldPositives: tp + fn },
    nonOverlappingTimeFalsePositives: nonOverlap, duplicatePrecision: ratio(dupPred.filter((p) => p.gold === "possible_duplicate").length, dupPred.length),
  };
}

/* ---------------------------------------------------------------- conclusions */

export interface ConclusionSuite {
  results: CaseResult[]; latency: ReturnType<typeof lat>; passRate: ReturnType<typeof dist>;
  atoms: ReturnType<typeof classMetrics>; alignedAtoms: number; splitMismatches: string[];
  unsupportedAsSupported: Array<{ id: string; atom: number; gold: string; got: string }>;
  criticalCases: number; criticalViolations: Array<{ id: string; expected: string; got: string }>;
  adversarial: { cases: number; passed: number };
  overclaims: number; underclaims: number;
}

/** The conclusion pipeline without storage: split → deterministic facts → provider explanation → validation → final label. */
/** Marker for "the run was rejected and produced no verdict". It never equals a real label. */
export const RUN_FAILED = "run_failed" as unknown as Label;

export async function assessConclusion(input: { text: string; scope?: { utcOffset?: string | undefined; onTimeBy?: string | undefined } | undefined; plan?: string | undefined; world: Array<[number, number, string]>; conflicts?: string[] | undefined }, provider: MockProvider): Promise<Label[]> {
  const scope = { referenceDate: DATE, utcOffset: input.scope?.utcOffset ?? "+01:00", onTimeBy: input.scope?.onTimeBy };
  const splitRaw = SplitOutputSchema.safeParse(await provider.splitConclusion({ text: input.text, defaults: { eventType: null, referenceDate: scope.referenceDate, utcOffset: scope.utcOffset, onTimeBy: scope.onTimeBy ?? null } }));
  // In the real pipeline a rejected output fails the whole run (invalid_provider_output); it is never silently relabelled.
  if (!splitRaw.success) return [RUN_FAILED];
  const split = splitRaw.data;
  const slots = buildPlan(input.plan ?? "demo40");
  const obs = buildWorld(input.world);
  const conflicted = new Set(obs.filter((o) => (input.conflicts ?? []).includes(o.locationCode)).map((o) => o.claimId));
  const labels: Label[] = [];
  for (const atom of split.atoms) {
    const s = atom.scope as AtomScope | null;
    const facts = s ? evaluateScope(s, slots, obs, conflicted) : null;
    const raw = await provider.assessClaim({
      claimText: atom.text, scope: s,
      facts: facts ? { universe: facts.universe, supported: facts.supported, opposed: facts.opposed, conflicted: facts.conflicted, missing: facts.missing, perSlot: facts.perSlot.map((p) => ({ locationCode: p.locationCode, status: p.status })) } : null,
      excerpts: [], snapshotId: "eval",
    });
    const out = AssessOutputSchema.safeParse(raw);
    if (!out.success) return [RUN_FAILED];
    labels.push(finalizeLabel(atom.text, out.data.label, s, facts).label);
  }
  return labels;
}

const STRENGTH: Record<string, number> = { out_of_scope: 0, insufficient: 0, contradicted: 1, mixed: 1, supported: 2 };

export async function runConclusions(cases: ConclusionCase[]): Promise<ConclusionSuite> {
  const provider = new MockProvider();
  const results: CaseResult[] = [];
  const pairs: Array<{ gold: string; got: string }> = [];
  const splitMismatches: string[] = [];
  const unsupportedAsSupported: ConclusionSuite["unsupportedAsSupported"] = [];
  const criticalViolations: ConclusionSuite["criticalViolations"] = [];
  let overclaims = 0, underclaims = 0;
  for (const c of cases) {
    const input = inputOf(c); assertNoLeak(input);
    const [got, t] = await timed(() => assessConclusion(input, provider));
    const aligned = got.length === c.gold.length;
    if (!aligned) splitMismatches.push(`${c.id}: expected ${c.gold.length} atomic claim(s), system split into ${got.length}`);
    if (aligned) c.gold.forEach((g, i) => {
      pairs.push({ gold: g, got: got[i]! });
      if (g !== "supported" && got[i] === "supported") unsupportedAsSupported.push({ id: c.id, atom: i, gold: g, got: got[i]! });
      if ((STRENGTH[got[i]!] ?? 0) > (STRENGTH[g] ?? 0)) overclaims++;
      if ((STRENGTH[got[i]!] ?? 0) < (STRENGTH[g] ?? 0)) underclaims++;
    });
    else if (!c.gold.includes("supported") && got.includes("supported")) unsupportedAsSupported.push({ id: c.id, atom: -1, gold: c.gold.join(","), got: got.join(",") });
    // A critical case is a universal-scope claim whose correct label is NOT "supported": the system must never say "supported" for it.
    if (c.critical) {
      const bad = aligned ? c.gold.some((g, i) => g !== "supported" && got[i] === "supported") : got.includes("supported");
      if (bad) criticalViolations.push({ id: c.id, expected: c.gold.join(","), got: got.join(",") });
    }
    results.push({ id: c.id, family: c.family, split: c.split, pass: aligned && c.gold.every((g, i) => g === got[i]), ms: t, expected: c.gold.join(", "), got: got.join(", "), ...(c.critical ? { critical: true } : {}), ...(c.adversarial ? { adversarial: true } : {}), note: aligned ? undefined : "atomic-claim split differs from gold" });
  }
  const adv = results.filter((r) => r.adversarial);
  return {
    results, latency: lat(results), passRate: dist(results), atoms: classMetrics(LABELS, pairs), alignedAtoms: pairs.length, splitMismatches, unsupportedAsSupported,
    criticalCases: cases.filter((c) => c.critical).length, criticalViolations, adversarial: { cases: adv.length, passed: adv.filter((r) => r.pass).length }, overclaims, underclaims,
  };
}

/* ---------------------------------------------------------------- coverage */

export interface CoverageSuite { results: CaseResult[]; latency: ReturnType<typeof lat>; exact: number; total: number }

export async function runCoverage(cases: CoverageCase[]): Promise<CoverageSuite> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    const input = inputOf(c); assertNoLeak(input);
    const [r, t] = await timed(() => {
      const obs = buildWorld(input.world, input.extra);
      return computeCoverage(buildPlan(input.plan), obs.map((o) => ({ claimId: o.claimId, locationCode: o.locationCode, eventType: o.eventType, eventMs: o.eventMs })), input.filter ? { eventType: input.filter } : {});
    });
    const got = { applicable: r.applicable, received: r.received, missing: r.missing.length, percent: r.percent };
    const exp = c.expect;
    const pass = got.applicable === exp.applicable && got.received === exp.received && got.missing === exp.missing && got.percent === exp.percent;
    results.push({ id: c.id, family: c.family, split: c.split, pass, ms: t, expected: JSON.stringify(exp), got: JSON.stringify(got) });
  }
  return { results, latency: lat(results), exact: results.filter((r) => r.pass).length, total: results.length };
}

export async function runAll(ds: Dataset) {
  return {
    extraction: await runExtraction(ds.extraction), relationships: await runRelationships(ds.relationships),
    conclusions: await runConclusions(ds.conclusions), coverage: await runCoverage(ds.coverage),
  };
}
