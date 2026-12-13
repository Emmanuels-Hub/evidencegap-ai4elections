import { execSync } from "node:child_process";
import { MOCK_ASSESS_PROMPT_VERSION, MOCK_MODEL, MOCK_PROMPT_VERSION } from "../../apps/functions/src/providers/mock";
import type { Dataset } from "./datasets";
import { fmt, matrixMarkdown } from "./metrics";
import type { PipelineSuite } from "./pipeline";
import { REL_LABELS, type CaseResult, type ConclusionSuite, type CoverageSuite, type ExtractionSuite, type RelationshipSuite } from "./suites";

export interface Gate { id: string; name: string; pass: boolean; detail: string }
export interface Suites { extraction: ExtractionSuite; relationships: RelationshipSuite; conclusions: ConclusionSuite; coverage: CoverageSuite; pipeline: PipelineSuite }

export function gitSha(): string {
  try { return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "not a git repository (no commit SHA available)"; }
}

export function computeGates(ds: Dataset, s: Suites, leakChecked: boolean): Gate[] {
  const c = s.conclusions;
  return [
    { id: "G1", name: "No critical universal-scope claim is labelled supported", pass: c.criticalViolations.length === 0, detail: `${c.criticalViolations.length} violation(s) in ${c.criticalCases} critical case(s)${c.criticalViolations.length ? ": " + c.criticalViolations.map((v) => `${v.id} (gold ${v.expected}, system ${v.got})`).join("; ") : ""}` },
    { id: "G2", name: "Citation exact-slice validity is 100%", pass: s.pipeline.citations.total > 0 && s.pipeline.citations.valid === s.pipeline.citations.total, detail: `${s.pipeline.citations.valid}/${s.pipeline.citations.total} citations in successful runs resolve to the exact source text` },
    { id: "G3", name: "Every invalid model output is rejected and no verdict is stored", pass: s.pipeline.invalidOutputs.total > 0 && s.pipeline.invalidOutputs.rejected === s.pipeline.invalidOutputs.total && s.pipeline.invalidOutputs.verdictsStoredOnFailure === 0, detail: `${s.pipeline.invalidOutputs.rejected}/${s.pipeline.invalidOutputs.total} rejected; ${s.pipeline.invalidOutputs.verdictsStoredOnFailure} verdict(s) stored on failure` },
    { id: "G4", name: "Coverage is exact on the deterministic fixtures", pass: s.coverage.exact === s.coverage.total, detail: `${s.coverage.exact}/${s.coverage.total} exact` },
    { id: "G5", name: "Extraction never fabricates an event time", pass: s.extraction.fabricatedTimes === 0, detail: `${s.extraction.fabricatedTimes} fabricated time(s)${s.extraction.fabricated.length ? ": " + s.extraction.fabricated.join("; ") : ""}` },
    { id: "G6", name: "No cross-project or cross-role leak in the isolation checks", pass: s.pipeline.isolation.checks > 0 && s.pipeline.isolation.leaks === 0, detail: `${s.pipeline.isolation.leaks} leak(s) in ${s.pipeline.isolation.checks} attempt(s)` },
    { id: "G7", name: "Gold labels never reached the system under test", pass: leakChecked, detail: leakChecked ? "every case was stripped to inputs and asserted free of gold and metadata keys before use" : "leak guard did not run" },
    { id: "G8", name: "Dataset integrity (unique ids, families kept whole in one split, holdout share at least 20%)", pass: ds.integrity.ok, detail: ds.integrity.ok ? "ok" : ds.integrity.problems.join("; ") },
  ];
}

const pct = (v: number | null) => (v === null ? "n/a" : `${(v * 100).toFixed(1)}%`);
const failuresOf = (name: string, rs: CaseResult[]) => rs.filter((r) => !r.pass).map((r) => ({ suite: name, ...r }));

export interface ReportJson {
  meta: {
    generatedAt: string; gitSha: string; node: string; platform: string; durationMs: number;
    provider: { mode: "mock"; model: string; extractionPromptVersion: string; assessmentPromptVersion: string };
    dataset: { combinedSha256: string; files: Record<string, string>; counts: Dataset["integrity"]["counts"] };
  };
  releaseBlocked: boolean; gates: Gate[]; targets: Array<{ name: string; value: number | null; met: boolean; n: string }>;
  suites: Suites; failures: Array<CaseResult & { suite: string }>;
}

export function buildReport(ds: Dataset, s: Suites, gates: Gate[], durationMs: number): { json: ReportJson; markdown: string } {
  const now = new Date().toISOString();
  const failures = [
    ...failuresOf("extraction", s.extraction.results), ...failuresOf("relationships", s.relationships.results),
    ...failuresOf("conclusions", s.conclusions.results), ...failuresOf("coverage", s.coverage.results), ...failuresOf("pipeline", s.pipeline.results),
  ];
  const rel = s.relationships.contradiction;
  const targets = [
    { name: "Contradiction precision at least 0.90", value: rel.precision, met: rel.precision !== null && rel.precision >= 0.9, n: `${rel.tp + rel.fp} predicted, ${rel.goldPositives} gold positives, ${rel.n} cases` },
  ];
  const meta = {
    generatedAt: now, gitSha: gitSha(), node: process.version, platform: process.platform, durationMs: Math.round(durationMs),
    provider: { mode: "mock" as const, model: MOCK_MODEL, extractionPromptVersion: MOCK_PROMPT_VERSION, assessmentPromptVersion: MOCK_ASSESS_PROMPT_VERSION },
    dataset: { combinedSha256: ds.combinedSha256, files: ds.hashes, counts: ds.integrity.counts },
  };
  const json: ReportJson = { meta, releaseBlocked: gates.some((g) => !g.pass), gates, targets, suites: s, failures };
  return { json, markdown: renderMarkdown(json, ds) };
}

function renderMarkdown(r: ReportJson, ds: Dataset): string {
  const s = r.suites;
  const L: string[] = [];
  const row = (cells: Array<string | number>) => `| ${cells.join(" | ")} |`;
  L.push("# EvidenceGap evaluation report", "");
  L.push(`> **This report measures the MOCK provider and the deterministic rules. It is not an evaluation of any language model.** There is no live provider, so no live-model quality, latency or cost has been measured.`);
  L.push(`> Labels were written by the build agent in one pass with no second labeller, so they are NOT independently verified and there is no disagreement rate. The holdout was read after the first run and is not blind. ${ds.integrity.counts["conclusions"]?.total ?? 0} conclusion cases, ${ds.integrity.counts["relationships"]?.total ?? 0} relationship pairs and ${ds.integrity.counts["extraction"]?.total ?? 0} extraction texts are far too few for confidence intervals. See fixtures/eval/README.md.`);
  L.push(`> Generated by \`npm run eval\`. Do not edit by hand.`, "");
  L.push(`**Release status: ${r.releaseBlocked ? "BLOCKED. At least one release gate failed." : "all release gates passed on this dataset (this is NOT a claim of production readiness)"}**`, "");
  L.push("## Run metadata", "");
  L.push(`- Generated: ${r.meta.generatedAt} (${r.meta.durationMs} ms)`, `- Code version: ${r.meta.gitSha}`, `- Node ${r.meta.node} on ${r.meta.platform}`);
  L.push(`- Provider: **mock**, model \`${r.meta.provider.model}\`, extraction prompt \`${r.meta.provider.extractionPromptVersion}\`, assessment prompt \`${r.meta.provider.assessmentPromptVersion}\``);
  L.push(`- Dataset SHA-256 (combined): \`${r.meta.dataset.combinedSha256}\``);
  for (const [k, v] of Object.entries(r.meta.dataset.files)) L.push(`  - ${k}: \`${v}\``);
  L.push("");
  L.push("## Release gates", "", row(["Gate", "Result", "Detail"]), row(["---", "---", "---"]));
  for (const g of r.gates) L.push(row([`${g.id} ${g.name}`, g.pass ? "PASS" : "**FAIL**", g.detail.replace(/\|/g, "/")]));
  L.push("");
  L.push("## Targets that are not gates", "");
  for (const t of r.targets) L.push(`- ${t.name}: **${t.met ? "met" : "NOT met"}** (measured ${fmt(t.value)}; ${t.n}). ${t.met ? "" : "Recommended action from docs/EVALUATION.md: disable the affected automation (contradiction suggestions) and keep the manual workflow until it is met."}`);
  L.push("- Reviewer-time reduction, usability and calibration targets: **not measured** (no reviewers, no pilot).", "");

  L.push("## Dataset", "", row(["File", "Total", "Dev", "Holdout", "Holdout share"]), row(["---", "---:", "---:", "---:", "---:"]));
  for (const [k, c] of Object.entries(ds.integrity.counts)) L.push(row([k, c.total, c.dev, c.holdout, pct(c.holdoutShare)]));
  L.push("");

  const x = s.extraction;
  L.push("## Extraction (mock regex reader)", "");
  L.push(`Case pass rate (all gold claims found, every field exact, nothing extra): overall ${pct(x.passRate.all)}, dev ${pct(x.passRate.dev)}, holdout ${pct(x.passRate.holdout)}.`, "");
  L.push(`- Claim recall ${pct(x.claimRecall)} (${x.matched}/${x.goldClaims}); claim precision ${pct(x.claimPrecision)} (${x.matched}/${x.predictedClaims}); over-extracted sentences: ${x.overExtracted}`);
  for (const f of ["locationCode", "eventType", "eventTime"] as const) {
    const v = x.fields[f];
    L.push(`- ${f}: ${v.exact}/${v.goldNonNull} exact; wrong ${v.wrong}, missing ${v.missing}, spurious ${v.spurious}`);
  }
  L.push(`- Fabricated event times: ${x.fabricatedTimes}`, `- Latency per case: p50 ${fmt(x.latency.p50)} ms, p95 ${fmt(x.latency.p95)} ms (n=${x.latency.n}; mock, in-process)`, "");

  const rl = s.relationships;
  L.push("## Relationship suggestions", "");
  L.push(`Case accuracy: overall ${pct(rl.metrics.accuracy)}; dev ${pct(rl.results.filter((q) => q.split === "dev" && q.pass).length / Math.max(1, rl.results.filter((q) => q.split === "dev").length))}; holdout ${pct(rl.results.filter((q) => q.split === "holdout" && q.pass).length / Math.max(1, rl.results.filter((q) => q.split === "holdout").length))}.`, "");
  L.push(`- Contradiction precision ${fmt(rl.contradiction.precision)} (TP ${rl.contradiction.tp}, FP ${rl.contradiction.fp}); recall ${fmt(rl.contradiction.recall)} (FN ${rl.contradiction.fn}); sample: ${rl.contradiction.n} pairs, ${rl.contradiction.goldPositives} gold positives`);
  L.push(`- Non-overlapping-time false positives (contradiction suggested for state-like events, other windows, other locations or other events): ${rl.nonOverlappingTimeFalsePositives.length}${rl.nonOverlappingTimeFalsePositives.length ? " (" + rl.nonOverlappingTimeFalsePositives.join(", ") + ")" : ""}`);
  L.push(`- Duplicate-candidate precision ${fmt(rl.duplicatePrecision)}. Source independence is never evaluated because the system never establishes it.`, "");
  L.push(matrixMarkdown(REL_LABELS, rl.metrics.matrix), "");
  L.push(`Latency per case: p50 ${fmt(rl.latency.p50)} ms, p95 ${fmt(rl.latency.p95)} ms.`, "");

  const c = s.conclusions;
  L.push("## Conclusion labels (deterministic evidence rules plus mock scope reader)", "");
  L.push(`Case pass rate (every atomic claim correct): overall ${pct(c.passRate.all)}, dev ${pct(c.passRate.dev)}, holdout ${pct(c.passRate.holdout)}. Adversarial or edge cases passed: ${c.adversarial.passed}/${c.adversarial.cases}.`, "");
  L.push(`- Atomic-claim macro-F1 ${fmt(c.atoms.macroF1)}; accuracy ${pct(c.atoms.accuracy)} over ${c.alignedAtoms} aligned atomic claims; cases where the system split the text differently from the gold: ${c.splitMismatches.length}`);
  L.push(`- **Unsupported-as-supported errors: ${c.unsupportedAsSupported.length}**${c.unsupportedAsSupported.length ? " (" + c.unsupportedAsSupported.map((u) => `${u.id}#${u.atom}: gold ${u.gold}, system ${u.got}`).join("; ") + ")" : ""}`);
  L.push(`- Critical universal-scope cases: ${c.criticalCases}; violations ${c.criticalViolations.length}`);
  L.push(`- Over-claims (system stronger than gold): ${c.overclaims}; under-claims (system weaker, the safe direction): ${c.underclaims}`, "");
  L.push(row(["Label", "Support", "Predicted", "Precision", "Recall", "F1"]), row(["---", "---:", "---:", "---:", "---:", "---:"]));
  for (const k of c.atoms.perClass) L.push(row([k.label, k.support, k.predicted, fmt(k.precision), fmt(k.recall), fmt(k.f1)]));
  L.push("", matrixMarkdown(c.atoms.perClass.map((k) => k.label), c.atoms.matrix), "");
  L.push(`Latency per case: p50 ${fmt(c.latency.p50)} ms, p95 ${fmt(c.latency.p95)} ms.`, "");

  const cv = s.coverage;
  L.push("## Coverage (deterministic)", "", `${cv.exact}/${cv.total} cases exact (applicable, received, missing and percentage all equal the hand-computed values).`, "");

  const p = s.pipeline;
  L.push("## Pipeline checks through the API (citations, invalid output, isolation)", "");
  L.push(`- Citation exact-slice validity: ${p.citations.valid}/${p.citations.total}`, `- Invalid or failed model runs rejected: ${p.invalidOutputs.rejected}/${p.invalidOutputs.total}; verdicts stored on failure: ${p.invalidOutputs.verdictsStoredOnFailure}`, `- Isolation attempts denied: ${p.isolation.checks - p.isolation.leaks}/${p.isolation.checks}`);
  L.push(`- Latency per scenario (each builds 28 reports and runs jobs in memory): p50 ${fmt(p.latency.p50, 0)} ms, p95 ${fmt(p.latency.p95, 0)} ms. The 60 s provider timeout is not exercised.`, "");
  L.push(row(["Case", "Check", "Result", "Observed"]), row(["---", "---", "---", "---"]));
  for (const q of p.results) L.push(row([q.id, q.family, q.pass ? "pass" : "**FAIL**", q.got.replace(/\|/g, "/")]));
  L.push("");

  L.push("## Not measured", "");
  L.push("- Any live model: quality, latency, cost per 100 reports or per conclusion, token use, outage behaviour against a real vendor.");
  L.push("- Reviewer usability, paired reviewer-time test, interpretation of uncertainty (no reviewers).");
  L.push("- OCR and PDF extraction (not built).", "- Scale and load.", "");

  L.push("## Every failing case", "", `${r.failures.length} case(s) did not match the gold label. Nothing is hidden.`, "");
  if (r.failures.length) {
    L.push(row(["Suite", "Case", "Family", "Split", "Expected", "System output"]), row(["---", "---", "---", "---", "---", "---"]));
    for (const f of r.failures) L.push(row([f.suite, f.id, f.family, f.split, f.expected.replace(/\|/g, "/"), (f.got + (f.note ? ` (${f.note})` : "")).replace(/\|/g, "/")]));
  }
  L.push("");
  return L.join("\n");
}
