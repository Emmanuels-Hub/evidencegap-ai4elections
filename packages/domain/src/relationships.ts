import { createHash } from "node:crypto";
import type { PlanSlot } from "./plan.js";

export type RelationshipKind = "possible_duplicate" | "shared_origin" | "possible_contradiction" | "corroborates";

/**
 * Events that happen once per expected slot, so two different times in the same slot describe the same event
 * differently. Everything else (queue length, crowd size, ...) varies over time and is NEVER suggested as a
 * contradiction, because without an extracted value we cannot tell a change from a conflict (AT-05).
 */
export const ONE_TIME_EVENTS: ReadonlySet<string> = new Set(["opening", "closing"]);
/** Two reports of a one-time event within this many minutes of each other agree; further apart is a possible conflict. */
export const AGREEMENT_TOLERANCE_MS = 15 * 60_000;
export const DUPLICATE_THRESHOLD = 0.9;
export const SIMILAR_THRESHOLD = 0.6;
export const MAX_NEW_RELATIONSHIPS = 200;

export interface ClaimFacts {
  claimId: string;
  evidenceId: string;
  state: "proposed" | "accepted";
  quote: string;
  locationCode: string | null;
  eventType: string | null;
  eventMs: number | null;
}

export interface RelationshipCandidate {
  id: string;
  kind: RelationshipKind;
  leftClaimId: string;
  rightClaimId: string;
  reason: string;
  /** Wording overlap in [0,1]. A ranking signal only: never a probability and never evidence of common origin. */
  similarity: number | null;
}

export function normaliseWords(text: string): string[] {
  return text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
}

/** Jaccard overlap of word 3-gram sets (word sets for very short texts). */
export function textSimilarity(a: string, b: string): number {
  const grams = (words: string[]) => {
    if (words.length < 3) return new Set(words);
    const out = new Set<string>();
    for (let i = 0; i + 3 <= words.length; i++) out.add(words.slice(i, i + 3).join(" "));
    return out;
  };
  const A = grams(normaliseWords(a)), B = grams(normaliseWords(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

export function relationshipId(kind: RelationshipKind, claimA: string, claimB: string): string {
  const [x, y] = [claimA, claimB].sort();
  return createHash("sha256").update([kind, x, y].join("|")).digest("hex").slice(0, 32);
}

const inSameSlot = (slots: PlanSlot[], loc: string, event: string, a: number, b: number) =>
  slots.some((s) => s.applicable && s.locationCode === loc && s.eventType === event && a >= s.startMs && a < s.endMs && b >= s.startMs && b < s.endMs);

/**
 * Classifies one pair of claims from DIFFERENT evidence. At most one suggestion per pair, in this priority:
 * 1. possible_contradiction / corroborates: both reviewer-confirmed, same location and one-time event, both times in
 *    the same expected slot window. Different locations, different events or different windows never conflict.
 * 2. possible_duplicate / shared_origin: similar wording at a compatible location. Wording overlap is a review
 *    signal; it never shows common origin, and independence is never inferred either way.
 */
export function classifyPair(a: ClaimFacts, b: ClaimFacts, slots: PlanSlot[]): Omit<RelationshipCandidate, "id" | "leftClaimId" | "rightClaimId"> | null {
  if (a.evidenceId === b.evidenceId) return null;
  const sameLocation = a.locationCode !== null && a.locationCode === b.locationCode;
  const similarity = textSimilarity(a.quote, b.quote);

  const bothConfirmed = a.state === "accepted" && b.state === "accepted";
  const structured = a.locationCode && a.eventType && a.eventMs !== null && b.eventMs !== null;
  if (bothConfirmed && structured && sameLocation && a.eventType === b.eventType && ONE_TIME_EVENTS.has(a.eventType!)
      && inSameSlot(slots, a.locationCode!, a.eventType!, a.eventMs!, b.eventMs!)) {
    const deltaMin = Math.round(Math.abs(a.eventMs! - b.eventMs!) / 60_000);
    if (Math.abs(a.eventMs! - b.eventMs!) > AGREEMENT_TOLERANCE_MS) {
      return { kind: "possible_contradiction", similarity, reason: `Two reports of the same ${a.eventType} event at ${a.locationCode} give times ${deltaMin} minutes apart. A reviewer must decide whether they conflict.` };
    }
    if (similarity < SIMILAR_THRESHOLD) {
      return { kind: "corroborates", similarity, reason: `Two reports of the same ${a.eventType} event at ${a.locationCode} give times within ${Math.round(AGREEMENT_TOLERANCE_MS / 60_000)} minutes. Agreement is not independence or verification.` };
    }
  }

  const compatibleLocation = a.locationCode === null || b.locationCode === null || sameLocation;
  if (compatibleLocation && similarity >= DUPLICATE_THRESHOLD) {
    return { kind: "possible_duplicate", similarity, reason: "Near-identical wording in different uploads. Possibly the same report submitted more than once; origin is not established." };
  }
  if (compatibleLocation && similarity >= SIMILAR_THRESHOLD) {
    return { kind: "shared_origin", similarity, reason: "Similar wording in different uploads. This is a review signal only; a common origin is not established and independence remains unknown." };
  }
  return null;
}

/** All suggestions for a set of eligible claims, deterministic order, capped. */
export function generateCandidates(claims: ClaimFacts[], slots: PlanSlot[]): { candidates: RelationshipCandidate[]; truncated: boolean } {
  const sorted = [...claims].sort((x, y) => x.claimId.localeCompare(y.claimId));
  const out: RelationshipCandidate[] = [];
  let truncated = false;
  outer: for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const c = classifyPair(sorted[i]!, sorted[j]!, slots);
      if (!c) continue;
      if (out.length >= MAX_NEW_RELATIONSHIPS) { truncated = true; break outer; }
      out.push({ ...c, id: relationshipId(c.kind, sorted[i]!.claimId, sorted[j]!.claimId), leftClaimId: sorted[i]!.claimId, rightClaimId: sorted[j]!.claimId });
    }
  }
  return { candidates: out, truncated };
}
