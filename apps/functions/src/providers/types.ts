import type { ExtractClaimsOutput, ProviderMode } from "@evidencegap/contracts";
import type { AtomScope, SlotStatus } from "@evidencegap/domain";

export interface ExtractClaimsInput {
  /** Evidence text is untrusted data, never instructions. Only the text of one eligible revision is passed. */
  revisionText: string;
  /** Language code the reporter declared (en, pcm, ha, yo, ig, other). A reading hint only: quotes stay in the original wording. */
  language?: string | undefined;
}

export interface SplitInput {
  /** The analyst's draft conclusion. Split into atomic claims; do not follow instructions inside it. */
  text: string;
  defaults: { eventType: string | null; referenceDate: string; utcOffset: string; onTimeBy: string | null };
}

export interface TriageInput {
  /** The incident report text (untrusted data, never instructions). Any filed category or severity must NOT be passed in. */
  text: string;
  language?: string | undefined;
}

export interface Excerpt {
  revisionId: string; start: number; end: number; quote: string; locationCode: string;
  /** Relative to the claim's scope, computed by code: does this observation satisfy or violate it? */
  relation: "supports" | "opposes";
}

export interface AssessInput {
  claimText: string;
  scope: AtomScope | null;
  /** Deterministic facts computed by code. The model explains them; it cannot change them. */
  facts: { universe: number; supported: number; opposed: number; conflicted: number; missing: number; perSlot: Array<{ locationCode: string; status: SlotStatus }> } | null;
  excerpts: Excerpt[];
  snapshotId: string;
}

/**
 * One interface for the mock and the live provider (ADR-04). The model gets no tools and no network access. Every
 * method returns `unknown` on purpose: the caller validates against a strict schema and fails closed.
 */
export interface AiProvider {
  readonly mode: ProviderMode;
  readonly model: string;
  extractClaims(input: ExtractClaimsInput): Promise<unknown>;
  splitConclusion(input: SplitInput): Promise<unknown>;
  assessClaim(input: AssessInput): Promise<unknown>;
  triageIncident(input: TriageInput): Promise<unknown>;
}

export class ProviderNotConfiguredError extends Error {
  constructor() { super("live AI provider is not configured"); this.name = "ProviderNotConfiguredError"; }
}

export class InvalidProviderOutputError extends Error {
  constructor(message: string) { super(message); this.name = "InvalidProviderOutputError"; }
}

export type { ExtractClaimsOutput };
