import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";

const Split = z.enum(["dev", "holdout"]);
const Label = z.enum(["supported", "contradicted", "mixed", "insufficient", "out_of_scope"]);
const Base = { id: z.string().regex(/^[A-Z]-\d{2,3}$/), family: z.string().min(1), split: Split };

export const ExtractionCase = z.object({
  ...Base,
  text: z.string().min(1),
  gold: z.array(z.object({ quote: z.string(), locationCode: z.string().nullable(), eventType: z.string().nullable(), eventTime: z.string().nullable() }).strict()),
}).strict();
export type ExtractionCase = z.infer<typeof ExtractionCase>;

const Side = z.object({ s: z.enum(["accepted", "proposed"]), e: z.string(), q: z.string(), loc: z.string().nullable(), ev: z.string().nullable(), t: z.string().regex(/^\d{2}:\d{2}$/).nullable() }).strict();
export const RelationshipLabel = z.enum(["possible_contradiction", "corroborates", "possible_duplicate", "shared_origin", "none"]);
export const RelationshipCase = z.object({ ...Base, a: Side, b: Side, gold: RelationshipLabel }).strict();
export type RelationshipCase = z.infer<typeof RelationshipCase>;

const World = z.array(z.tuple([z.number().int().min(1).max(40), z.number().int().min(1).max(40), z.string().regex(/^\d{2}:\d{2}$/)]));
export const ConclusionCase = z.object({
  ...Base,
  adversarial: z.boolean().optional(),
  critical: z.boolean().optional(),
  text: z.string().min(1),
  scope: z.object({ utcOffset: z.string().optional(), onTimeBy: z.string().optional() }).strict().optional(),
  plan: z.enum(["demo40", "allNA", "closingOnly"]).optional(),
  world: World,
  conflicts: z.array(z.string()).optional(),
  gold: z.array(Label).min(1),
}).strict();
export type ConclusionCase = z.infer<typeof ConclusionCase>;

export const CoverageCase = z.object({
  ...Base,
  plan: z.enum(["demo40", "allNA", "demo40-PU040-NA", "demo40-PU001-NA", "twoEvents"]),
  filter: z.string().optional(),
  world: World,
  extra: z.array(z.object({ loc: z.string(), t: z.string() })).optional(),
  expect: z.object({ applicable: z.number().int(), received: z.number().int(), missing: z.number().int(), percent: z.number().nullable() }).strict(),
}).strict();
export type CoverageCase = z.infer<typeof CoverageCase>;

const FILES = {
  extraction: ["fixtures/eval/extraction.json", z.array(ExtractionCase)],
  relationships: ["fixtures/eval/relationships.json", z.array(RelationshipCase)],
  conclusions: ["fixtures/eval/conclusions.json", z.array(ConclusionCase)],
  coverage: ["fixtures/eval/coverage.json", z.array(CoverageCase)],
} as const;

export interface Dataset {
  extraction: ExtractionCase[]; relationships: RelationshipCase[]; conclusions: ConclusionCase[]; coverage: CoverageCase[];
  hashes: Record<string, string>; combinedSha256: string;
  integrity: { ok: boolean; problems: string[]; counts: Record<string, { total: number; dev: number; holdout: number; holdoutShare: number }> };
}

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export function loadDataset(): Dataset {
  const hashes: Record<string, string> = {};
  const out: Record<string, unknown[]> = {};
  for (const [name, [path, schema]] of Object.entries(FILES)) {
    const raw = readFileSync(path);
    hashes[name] = sha(raw);
    out[name] = (schema as z.ZodType<unknown[]>).parse(JSON.parse(raw.toString("utf8")));
  }
  const problems: string[] = [];
  const counts: Dataset["integrity"]["counts"] = {};
  const seen = new Set<string>();
  for (const [name, list] of Object.entries(out)) {
    const cases = list as Array<{ id: string; family: string; split: "dev" | "holdout" }>;
    for (const c of cases) { if (seen.has(c.id)) problems.push(`duplicate id ${c.id}`); seen.add(c.id); }
    // A family must live entirely in one split, so paraphrases of one scenario cannot leak across it.
    const famSplit = new Map<string, Set<string>>();
    for (const c of cases) famSplit.set(c.family, (famSplit.get(c.family) ?? new Set()).add(c.split));
    for (const [f, s] of famSplit) if (s.size > 1) problems.push(`${name}: family "${f}" appears in both dev and holdout`);
    const holdout = cases.filter((c) => c.split === "holdout").length;
    counts[name] = { total: cases.length, dev: cases.length - holdout, holdout, holdoutShare: cases.length ? holdout / cases.length : 0 };
    if (name !== "coverage" && counts[name]!.holdoutShare < 0.2) problems.push(`${name}: holdout share ${(counts[name]!.holdoutShare * 100).toFixed(1)}% is below 20%`);
  }
  return {
    extraction: out["extraction"] as ExtractionCase[], relationships: out["relationships"] as RelationshipCase[],
    conclusions: out["conclusions"] as ConclusionCase[], coverage: out["coverage"] as CoverageCase[],
    hashes, combinedSha256: sha(Object.keys(hashes).sort().map((k) => k + ":" + hashes[k]).join("\n")),
    integrity: { ok: problems.length === 0, problems, counts },
  };
}

/** The ONLY view of a case that the system under test may receive: gold labels, expectations and metadata are removed. */
export function inputOf<T extends Record<string, unknown>>(c: T): Omit<T, "gold" | "expect" | "family" | "split" | "critical" | "adversarial" | "id"> {
  const { gold: _g, expect: _e, family: _f, split: _s, critical: _c, adversarial: _a, id: _i, ...rest } = c;
  return rest as never;
}
export const FORBIDDEN_INPUT_KEYS = ["gold", "expect", "family", "split", "critical", "adversarial", "id"] as const;
