import type { StructuredClaim } from "@evidencegap/contracts";
import { deterministicLabel, type AtomScope, type ScopeFacts } from "@evidencegap/domain";
import { parseAtomScope, splitText } from "./mockConclusion.js";
import type { AiProvider, AssessInput, ExtractClaimsInput, SplitInput, TriageInput } from "./types.js";

export const MOCK_PROMPT_VERSION = "mock-extract-v2";
export const MOCK_ASSESS_PROMPT_VERSION = "mock-assess-v1";
export const MOCK_MODEL = "mock-deterministic";
export const MOCK_TRIAGE_PROMPT_VERSION = "mock-triage-v1";

/** Keyword baseline for triage. Rules were written from the DEV split of the organiser incident data only (see docs/TRIAGE_EVAL.md). */
const TRIAGE_RULES: Array<[RegExp, string, number]> = [
  [/\b(intimidat\w*|threat\w*|harass\w*)\b/i, "intimidation", 4],
  [/\b(ramp|wheelchair|steps|accessib\w*)\b/i, "accessibility_barrier", 3],
  [/\b(card reader|not working|equipment|machine|malfunction\w*)\b/i, "equipment_failure", 3],
  [/\b(did not know|which unit|information|unclear|confus\w*)\b/i, "information_gap", 2],
  [/\b(materials? (?:arrived )?late|late materials?|delayed? (?:delivery|materials?))\b/i, "logistics_delay", 2],
  [/\b(queue|shade|long line)\b/i, "queue_management", 1],
  [/\b(assisted|promptly|helpful|orderly|smooth\w*|courteous)\b/i, "positive_practice", 0],
];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * Regex-based field reader for the mock only. Fields stay null unless the sentence states them; a time is read
 * only when its zone is written as "WAT" (UTC+1), so no timezone is ever guessed.
 */
export function mockStructure(sentence: string): StructuredClaim {
  const loc = /\b([A-Z]{2,4}-\d{2,5})\b/.exec(sentence)?.[1] ?? null;
  const eventType = /\b(opened|opening)\b/i.test(sentence) ? "opening" : null;
  let eventTime: string | null = null;
  const t = /\b(\d{1,2}):(\d{2})\s*WAT\s+on\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\b/i.exec(sentence);
  if (t) {
    const month = MONTHS.indexOf(t[4]!.toLowerCase()) + 1;
    const [h, m, d, y] = [Number(t[1]), Number(t[2]), Number(t[3]), Number(t[5])];
    if (month > 0 && h < 24 && m < 60 && d >= 1 && d <= 31) {
      const pad = (n: number) => String(n).padStart(2, "0");
      eventTime = `${y}-${pad(month)}-${pad(d)}T${pad(h)}:${pad(m)}:00+01:00`;
    }
  }
  return { locationCode: loc, eventType, eventTime };
}

/**
 * Deterministic mock: every sentence containing a digit becomes a proposed claim. It is NOT a model and its
 * output must always be labelled mock (providerMode: "mock"). Offsets are Unicode code points.
 */
export class MockProvider implements AiProvider {
  readonly mode = "mock" as const;
  readonly model = MOCK_MODEL;

  async extractClaims({ revisionText }: ExtractClaimsInput): Promise<unknown> {
    const chars = Array.from(revisionText);
    const claims: Array<{ proposition: string; span: { start: number; end: number }; quote: string; structured: StructuredClaim }> = [];
    let start = 0;
    for (let i = 0; i <= chars.length; i++) {
      const atEnd = i === chars.length;
      if (!atEnd && !".!?\n".includes(chars[i]!)) continue;
      const end = atEnd ? i : i + 1;
      const raw = chars.slice(start, end).join("");
      const lead = raw.length - raw.trimStart().length; // leading whitespace is BMP, so UTF-16 length == code points
      const quote = raw.trim();
      if (quote && /\d/.test(quote)) {
        claims.push({
          proposition: quote, span: { start: start + lead, end: start + lead + Array.from(quote).length }, quote, structured: mockStructure(quote),
        });
      }
      start = end;
    }
    return { providerMode: this.mode, promptVersion: MOCK_PROMPT_VERSION, claims };
  }

  async splitConclusion(input: SplitInput): Promise<unknown> {
    const atoms = splitText(input.text).map((text) => ({ text, scope: parseAtomScope(text, input.defaults) }));
    return { providerMode: this.mode, promptVersion: MOCK_ASSESS_PROMPT_VERSION, model: this.model, atoms };
  }

  /** Keyword baseline: category from fixed phrases, severity from the category's typical level (the text itself does not carry severity). */
  async triageIncident({ text }: TriageInput): Promise<unknown> {
    const hit = TRIAGE_RULES.find(([re]) => re.test(text));
    return {
      providerMode: this.mode, promptVersion: MOCK_TRIAGE_PROMPT_VERSION, model: this.model,
      category: hit?.[1] ?? "other", severity: hit?.[2] ?? 2,
      rationale: hit ? "Matched a fixed phrase for this category. Severity is the category's typical level, not read from the text." : "No fixed phrase matched; filed as other with a middle severity. A person should read it.",
    };
  }

  /** Proposes the label the supplied deterministic facts imply, with a templated rationale and citations to the excerpts it was given. */
  async assessClaim(input: AssessInput): Promise<unknown> {
    const f = input.facts;
    let label: string = "insufficient";
    let rationale = "No checkable scope could be determined for this claim, so the submitted evidence cannot support or contradict it.";
    if (input.scope && f) {
      const facts: ScopeFacts = { universe: f.universe, supported: f.supported, opposed: f.opposed, conflicted: f.conflicted, missing: f.missing, perSlot: [], statedCountMismatch: null, limitations: [] };
      label = deterministicLabel(input.scope as AtomScope, facts);
      rationale = `Of ${f.universe} expected slot(s) in scope: ${f.supported} cleanly supported, ${f.opposed} contrary, ${f.conflicted} conflicting, ${f.missing} without a confirmed observation. This reflects the submitted evidence only.`;
    }
    const pick = (rel: "supports" | "opposes") => input.excerpts.filter((e) => e.relation === rel).slice(0, 3);
    const citations = label === "supported" ? pick("supports") : label === "contradicted" ? pick("opposes") : label === "mixed" ? [...pick("supports"), ...pick("opposes")] : [];
    return {
      providerMode: this.mode, promptVersion: MOCK_ASSESS_PROMPT_VERSION, model: this.model, label, rationale,
      citations: citations.map((e) => ({ revisionId: e.revisionId, start: e.start, end: e.end, quote: e.quote })),
    };
  }
}
