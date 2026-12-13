import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadDataset } from "./datasets";
import { runPipeline } from "./pipeline";
import { buildReport, computeGates } from "./report";
import { runAll } from "./suites";

/**
 * `npm run eval`. Runs every suite against the MOCK provider and deterministic rules, writes docs/EVAL_REPORT.md and
 * docs/eval-report.json (always, even when a gate fails, so the failure is visible), then fails if a RELEASE GATE failed.
 * Quality targets that are not gates are reported, not asserted.
 */
describe("evaluation harness (mock provider, synthetic data)", () => {
  it("runs all suites, writes the report and passes the release gates", async () => {
    const t0 = performance.now();
    const ds = loadDataset();
    const suites = { ...(await runAll(ds)), pipeline: await runPipeline() };
    const gates = computeGates(ds, suites, true);
    const { json, markdown } = buildReport(ds, suites, gates, performance.now() - t0);
    writeFileSync("docs/EVAL_REPORT.md", markdown, "utf8");
    writeFileSync("docs/eval-report.json", JSON.stringify(json, null, 2) + "\n", "utf8");

    const failed = gates.filter((g) => !g.pass);
    expect(failed.map((g) => `${g.id} ${g.name}: ${g.detail}`), "release gates that failed (see docs/EVAL_REPORT.md)").toEqual([]);
  }, 300_000);
});
