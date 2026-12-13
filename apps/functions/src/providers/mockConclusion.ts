import type { AtomScopeValue } from "@evidencegap/contracts";
import type { SplitInput } from "./types.js";

/**
 * Constrained grammar for the MOCK only (a real model would replace it). It never guesses: when a claim does not
 * state a quantifier and an event it returns scope = null and the claim stays unevaluable.
 */
const VERBISH = /\b(opened|closed|opening|closing|won|was|were|is|are|had|has|did|reported|started|finished|stayed|remained)\b/i;

export function splitText(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter(Boolean)) {
    const parts = sentence.split(/\s+and\s+/);
    let current = parts[0] ?? "";
    for (const next of parts.slice(1)) {
      const wordsOk = current.split(/\s+/).length >= 3 && next.split(/\s+/).length >= 3;
      if (wordsOk && VERBISH.test(next)) { out.push(current.trim()); current = next; } else current = current + " and " + next;
    }
    out.push(current.trim());
  }
  return out.map((s) => s.replace(/[;]+$/, "").trim()).filter(Boolean).slice(0, 12);
}

const CODE = /\b([A-Z]{2,4})-(\d{2,5})\b/g;

/**
 * Words the grammar fully understands or that carry no meaning of their own. ANY other word is a qualifier the grammar did not
 * read ("generally", "punctually", "around", "most", ...). Dropping it would silently turn a weaker or different claim into a
 * checkable one and over-support it, so a claim containing one is left unscoped (labelled insufficient) instead.
 */
const GRAMMAR_WORDS = new Set([
  "a", "an", "the", "all", "every", "any", "some", "at", "least", "one", "of", "polling", "unit", "units", "pu", "pus", "location", "locations",
  "report", "reports", "for", "state", "states", "show", "shows", "showed", "they", "it", "that", "opened", "open", "opening", "closed", "closing",
  "by", "before", "after", "on", "time", "to", "through", "and", "in", "were", "was", "had", "has", "have", "been", "per", "plan", "each", "their", "its",
]);
export const hasUnreadWords = (text: string): boolean => {
  // "not later than" / "no later than" belong to a time rule the grammar reads; a bare "not" or "no" must still block
  // (otherwise "PU-001 not opened at 08:30" would lose its negation and be over-supported).
  const residual = text.replace(/\b(?:not|no) later than\b/gi, " ").replace(CODE, " ").replace(/\d{1,2}:\d{2}/g, " ").replace(/\d+/g, " ");
  return (residual.match(/\p{L}+/gu) ?? []).some((w) => !GRAMMAR_WORDS.has(w.toLowerCase()));
};

function expandRange(a: [string, string], b: [string, string]): string[] | null {
  if (a[0] !== b[0] || a[1].length !== b[1].length) return null;
  const from = Number(a[1]), to = Number(b[1]);
  if (to < from || to - from > 399) return null;
  return Array.from({ length: to - from + 1 }, (_, i) => `${a[0]}-${String(from + i).padStart(a[1].length, "0")}`);
}

export function parseAtomScope(text: string, d: SplitInput["defaults"]): AtomScopeValue | null {
  const eventType = /\b(opened|opening|open)\b/i.test(text) ? "opening" : /\b(closed|closing)\b/i.test(text) ? "closing" : d.eventType;
  if (!eventType) return null;

  const codes = [...text.matchAll(CODE)].map((m) => [m[1]!, m[2]!] as [string, string]);
  let quantifier: AtomScopeValue["quantifier"] | null = null;
  let locations: string[] | null = null;
  let statedCount: number | null = null;
  const range = /\b([A-Z]{2,4}-\d{2,5})\s+(?:to|through|-)\s+([A-Z]{2,4}-\d{2,5})\b/.exec(text);
  if (range) {
    const a = /^([A-Z]{2,4})-(\d{2,5})$/.exec(range[1]!)!, b = /^([A-Z]{2,4})-(\d{2,5})$/.exec(range[2]!)!;
    const exp = expandRange([a[1]!, a[2]!], [b[1]!, b[2]!]);
    if (!exp) return null;
    quantifier = "listed"; locations = exp;
  } else if (codes.length > 0) {
    quantifier = "listed"; locations = [...new Set(codes.map(([p, n]) => `${p}-${n}`))];
  } else if (/\b(all|every)\b/i.test(text)) {
    quantifier = "all";
    const n = /\ball\s+(\d+)\b/i.exec(text);
    statedCount = n ? Number(n[1]) : null;
  } else if (/\b(at least one|some|any|one)\s+(?:of the\s+)?(?:polling units?|locations?|PUs?)\b/i.test(text)) quantifier = "any";
  if (!quantifier) return null;
  if (hasUnreadWords(text)) return null;
  if (/\bon time\b/i.test(text) && !d.onTimeBy) return null; // "on time" without a stated standard cannot be checked
  if (statedCount !== null && statedCount > 100000) return null; // not a plausible count of locations

  const hhmm = (h: string, m: string) => Date.parse(`${d.referenceDate}T${h.padStart(2, "0")}:${m}:00${d.utcOffset}`);
  let timeRule: AtomScopeValue["timeRule"] = null;
  const by = /\b(?:by|before|not later than|no later than)\s+(\d{1,2}):(\d{2})\b/i.exec(text);
  const after = /\bafter\s+(\d{1,2}):(\d{2})\b/i.exec(text);
  const at = /\bat\s+(\d{1,2}):(\d{2})\b/i.exec(text);
  if (by) timeRule = { op: "not_after", ms: hhmm(by[1]!, by[2]!) };
  else if (after) timeRule = { op: "not_before", ms: hhmm(after[1]!, after[2]!) };
  else if (at) timeRule = { op: "at", ms: hhmm(at[1]!, at[2]!) };
  else if (/\bon time\b/i.test(text) && d.onTimeBy) { const [h, m] = d.onTimeBy.split(":"); timeRule = { op: "not_after", ms: hhmm(h!, m!) }; }
  if (timeRule !== null && Number.isNaN(timeRule.ms)) return null;
  return { quantifier, locations, eventType, timeRule, statedCount };
}
