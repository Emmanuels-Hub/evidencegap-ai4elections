import { createHash } from "node:crypto";
import type { PlanSlot } from "./plan.js";

export type Label = "supported" | "contradicted" | "mixed" | "insufficient" | "out_of_scope";
export type Quantifier = "all" | "listed" | "any";
export interface TimeRule { op: "at" | "not_after" | "not_before"; ms: number }

/** The checkable scope of one atomic claim. Always explicit; timezones and dates are never guessed. */
export interface AtomScope {
  quantifier: Quantifier;
  /** For `listed`: the location codes named in the claim. `all` and `any` range over the plan. */
  locations: string[] | null;
  eventType: string;
  timeRule: TimeRule | null;
  /** A number written in the claim ("All 40 ..."), cross-checked against the plan by code, never trusted. */
  statedCount: number | null;
}

/** A reviewer-confirmed observation eligible at snapshot time. */
export interface ScopedObservation { claimId: string; evidenceId: string; revisionId: string; locationCode: string; eventType: string; eventMs: number }

export type SlotStatus = "supported" | "opposed" | "conflicted" | "missing" | "not_in_plan";

export interface ScopeFacts {
  universe: number;
  supported: number;
  opposed: number;
  conflicted: number;
  missing: number;
  perSlot: Array<{ key: string | null; locationCode: string; status: SlotStatus; claimIds: string[] }>;
  statedCountMismatch: { stated: number; actual: number } | null;
  limitations: string[];
}

/** Words that mean the claim is about validity, fraud, outcomes or identities: never evaluated here (CLAUDE.md mission). */
const OUT_OF_SCOPE_RE = /\b(won|win|winner|winning|elected|victory|fraud\w*|rigg\w*|stolen|steal|legitim\w*|illegitim\w*|valid(?:ity)?|invalid|fair(?:ly|ness)?|free and fair|cheat\w*|ballot[- ]stuff\w*|outcome|results?|certif\w*|voter identit\w*|identity|who voted)\b/i;
export const isOutOfScopeText = (text: string): boolean => OUT_OF_SCOPE_RE.test(text);

const satisfies = (rule: TimeRule | null, ms: number): boolean => {
  if (!rule) return true;
  if (rule.op === "at") return Math.floor(ms / 60_000) === Math.floor(rule.ms / 60_000);
  if (rule.op === "not_after") return ms <= rule.ms;
  return ms >= rule.ms;
};

/**
 * Deterministic evaluation of one atomic claim's scope against the frozen observations.
 * Universe: `all` = every applicable slot of the event type; `listed` = the named locations (a location with no
 * applicable slot counts as missing/not_in_plan); `any` = every applicable slot (support needs only one).
 * A slot is `conflicted` when it has both supporting and opposing observations, or an observation that sits in an
 * unresolved contradiction suggestion. Missing observations are unknown, never opposition.
 */
export function evaluateScope(scope: AtomScope, slots: PlanSlot[], observations: ScopedObservation[], conflictedClaims: ReadonlySet<string>): ScopeFacts {
  const applicable = slots.filter((s) => s.applicable && s.eventType === scope.eventType);
  const limitations: string[] = [];
  let universeSlots: PlanSlot[];
  const notInPlan: string[] = [];
  if (scope.quantifier === "listed") {
    const wanted = new Set(scope.locations ?? []);
    universeSlots = applicable.filter((s) => wanted.has(s.locationCode));
    const present = new Set(universeSlots.map((s) => s.locationCode));
    for (const l of wanted) if (!present.has(l)) notInPlan.push(l);
  } else universeSlots = applicable;

  const perSlot: ScopeFacts["perSlot"] = [];
  let supported = 0, opposed = 0, conflicted = 0, missing = 0;
  for (const slot of universeSlots) {
    const obs = observations.filter((o) => o.locationCode === slot.locationCode && o.eventType === slot.eventType && o.eventMs >= slot.startMs && o.eventMs < slot.endMs);
    const sup = obs.filter((o) => satisfies(scope.timeRule, o.eventMs));
    const opp = obs.filter((o) => !satisfies(scope.timeRule, o.eventMs));
    const inConflict = obs.some((o) => conflictedClaims.has(o.claimId));
    let status: SlotStatus;
    if (obs.length === 0) { status = "missing"; missing++; }
    else if ((sup.length > 0 && opp.length > 0) || inConflict) { status = "conflicted"; conflicted++; }
    else if (opp.length > 0) { status = "opposed"; opposed++; }
    else { status = "supported"; supported++; }
    perSlot.push({ key: slot.key, locationCode: slot.locationCode, status, claimIds: obs.map((o) => o.claimId) });
  }
  for (const l of notInPlan) { perSlot.push({ key: null, locationCode: l, status: "not_in_plan", claimIds: [] }); missing++; }
  if (notInPlan.length) limitations.push(`${notInPlan.length} named location(s) have no applicable expected slot for ${scope.eventType} in this plan: ${notInPlan.join(", ")}.`);
  const universe = universeSlots.length + notInPlan.length;
  const statedCountMismatch = scope.quantifier === "all" && scope.statedCount !== null && scope.statedCount !== universe ? { stated: scope.statedCount, actual: universe } : null;
  if (statedCountMismatch) limitations.push(`The claim states ${statedCountMismatch.stated} locations but the plan has ${statedCountMismatch.actual} applicable expected slots.`);
  if (universe === 0) limitations.push("No applicable expected slots match this scope.");
  if (missing > 0) limitations.push(`${missing} of ${universe} expected slot(s) have no confirmed observation. Missing reports are unknown, not evidence for or against the claim.`);
  if (conflicted > 0) limitations.push(`${conflicted} slot(s) have conflicting or unresolved-contradiction observations.`);
  return { universe, supported, opposed, conflicted, missing, perSlot, statedCountMismatch, limitations };
}

/**
 * The label the evidence permits. This is authoritative: a model may not exceed it.
 * Universal (all/listed): supported only when every slot in scope is cleanly supported and any stated count matches.
 * Existential (any): one clean supporting slot is enough.
 */
export function deterministicLabel(scope: AtomScope, f: ScopeFacts): Label {
  if (f.universe === 0) return "insufficient";
  if (scope.quantifier === "any") {
    if (f.supported >= 1) return "supported";
    if (f.conflicted >= 1) return "mixed";
    if (f.missing === 0 && f.opposed > 0) return "contradicted";
    return "insufficient";
  }
  const hasSupport = f.supported + f.conflicted > 0;
  const hasOpposition = f.opposed + f.conflicted > 0;
  if (hasSupport && hasOpposition) return "mixed";
  if (hasOpposition) return "contradicted";
  if (f.missing === 0 && f.supported === f.universe && !f.statedCountMismatch) return "supported";
  return "insufficient";
}

export interface FinalLabel { label: Label; aiLabel: Label | null; overridden: boolean; notes: string[] }

/**
 * Combine a model's proposed label with the deterministic one. Evaluable claims always take the deterministic label.
 * Claims about validity/fraud/winners are out_of_scope whatever the model says. Claims without an evaluable scope can
 * only be insufficient or out_of_scope; a model cannot supply supported/contradicted/mixed without evidence.
 */
export function finalizeLabel(text: string, aiLabel: Label | null, scope: AtomScope | null, facts: ScopeFacts | null): FinalLabel {
  const notes: string[] = [];
  let label: Label;
  if (isOutOfScopeText(text)) { label = "out_of_scope"; notes.push("The claim concerns validity, fraud, results or identities, which this project never evaluates."); }
  else if (scope && facts) label = deterministicLabel(scope, facts);
  else if (aiLabel === "out_of_scope") label = "out_of_scope";
  else { label = "insufficient"; notes.push("No checkable scope could be determined for this claim, so the evidence cannot support or contradict it."); }
  const overridden = aiLabel !== null && aiLabel !== label;
  if (overridden) notes.push(`The model proposed "${aiLabel}"; the evidence rules give "${label}", which is used.`);
  return { label, aiLabel, overridden, notes };
}

/** A reviewer may be more cautious than the evidence rules but may never certify "supported" beyond them. */
export function reviewerLabelAllowed(proposed: Label, final: Label): boolean {
  return proposed !== "supported" || final === "supported";
}

export function canonicalSha256(value: unknown): string {
  const canon = (v: unknown): string => {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + canon(o[k])).join(",") + "}";
  };
  return createHash("sha256").update(canon(value)).digest("hex");
}
