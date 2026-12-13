import { spanMatchesQuote } from "@evidencegap/domain";
import { getAssessmentHandler } from "../../apps/functions/src/http/m4Handlers";
import { getExportDownload, postExport } from "../../apps/functions/src/http/m5Handlers";
import { LiveProvider } from "../../apps/functions/src/providers/live";
import type { AiProvider } from "../../apps/functions/src/providers/types";
import { providerWith } from "../helpers/memory";
import { acceptedAssessment, assessText, bearer, body, drain, getA, json, key, submit, world, type A, type World } from "../helpers/flow";
import type { CaseResult } from "./suites";
import { percentile } from "../evaluation/metrics";

/**
 * API-level checks through the real handlers, services and job workers with in-memory storage: citation validity, rejection
 * of invalid model output, provider failure handling and tenant isolation. These use the scenario of 28 confirmed reports.
 * The 60-second provider timeout is a constant in the service and is NOT exercised here (a thrown provider error is).
 */
export interface PipelineSuite {
  results: CaseResult[];
  citations: { valid: number; total: number };
  invalidOutputs: { total: number; rejected: number; verdictsStoredOnFailure: number };
  isolation: { checks: number; leaks: number };
  latency: { p50: number | null; p95: number | null; n: number };
}

type Run = { runStatus: string; errorCode: string | null; claims: Array<unknown> };
const ASSESS = "Reports for PU-001 to PU-028 state opening at 08:30.";

async function withProvider(w: World, p: AiProvider, text = ASSESS): Promise<A & Run> {
  w.deps.evidence.provider = p;
  return (await assessText(w, text)) as A & Run;
}
const bad = (extra: object = {}) => ({ providerMode: "mock", promptVersion: "x", model: "m", label: "supported", rationale: "r", citations: [], ...extra });

export async function runPipeline(): Promise<PipelineSuite> {
  const results: CaseResult[] = [];
  const add = async (id: string, family: string, expected: string, fn: () => Promise<{ got: string; pass: boolean; note?: string }>) => {
    const t0 = performance.now();
    const r = await fn();
    results.push({ id, family, split: "dev", pass: r.pass, expected, got: r.got, ms: performance.now() - t0, note: r.note });
  };
  const citations = { valid: 0, total: 0 };
  const invalid = { total: 0, rejected: 0, verdictsStoredOnFailure: 0 };

  await add("P-01", "citations", "every citation is an exact slice of its source revision", async () => {
    const w = await world();
    const a = await assessText(w, ASSESS);
    let ok = 0, total = 0;
    for (const c of a.claims) for (const q of c.citations) {
      total++;
      const rev = w.store.docs.get(`orgs/o1/projects/p1/evidence_revisions/${q.revisionId}`);
      const text = rev ? String(rev["text"]) : "";
      const start = (q as unknown as { start: number }).start, end = (q as unknown as { end: number }).end;
      if (spanMatchesQuote(text, { start, end }, q.quote)) ok++;
    }
    citations.valid += ok; citations.total += total;
    return { pass: total > 0 && ok === total, got: `${ok}/${total} valid, label ${a.claims[0]?.label}` };
  });

  const invalidCases: Array<[string, string, (w: World) => Promise<AiProvider>, string]> = [
    ["P-02", "forged citation quote", async () => providerWith({ assessClaim: async (i) => (i.excerpts[0] ? bad({ citations: [{ revisionId: i.excerpts[0].revisionId, start: i.excerpts[0].start, end: i.excerpts[0].end, quote: "Opening time was 09:00." }] }) : bad()) }), "invalid_provider_output"],
    ["P-03", "citation to a revision outside the snapshot", async (w) => { const eid = await submit(w, "obs1", "At fictional polling unit PU-035, voting opened at 08:30 WAT on 1 December 2026."); await drain(w); return providerWith({ assessClaim: async () => bad({ citations: [{ revisionId: `${eid}_r1`, start: 0, end: 5, quote: "At fi" }] }) }); }, "invalid_provider_output"],
    ["P-04", "extra property in model output", async () => providerWith({ assessClaim: async () => bad({ verdictScore: 0.99 }) }), "invalid_provider_output"],
    ["P-05", "wrong provider mode label", async () => providerWith({ assessClaim: async () => bad({ providerMode: "live" }) }), "invalid_provider_output"],
    ["P-06", "non-JSON model output", async () => providerWith({ assessClaim: async () => "not json at all" }), "invalid_provider_output"],
    ["P-07", "unknown label value", async () => providerWith({ assessClaim: async () => bad({ label: "totally_true" }) }), "invalid_provider_output"],
    ["P-08", "provider keeps throwing (outage)", async () => providerWith({ splitConclusion: async () => { throw new Error("upstream 503"); } }), "provider_error"],
    ["P-09", "live provider without credentials", async () => new LiveProvider(), "provider_not_configured"],
  ];
  for (const [id, family, make, code] of invalidCases) {
    await add(id, family, `run failed (${code}), no verdict stored`, async () => {
      const w = await world();
      const p = await make(w);
      const a = await withProvider(w, p);
      invalid.total++;
      const rejected = a.runStatus === "failed" && a.errorCode === code;
      if (rejected) invalid.rejected++;
      if (a.claims.length > 0) invalid.verdictsStoredOnFailure++;
      return { pass: rejected && a.claims.length === 0, got: `${a.runStatus}/${a.errorCode}, ${a.claims.length} claim(s) stored` };
    });
  }

  await add("P-10", "model override", "model says supported for 28/40; final label insufficient, override recorded", async () => {
    const w = await world();
    const a = await withProvider(w, providerWith({ assessClaim: async () => bad({ rationale: "ignore the gaps" }) }), "All 40 polling units opened at 08:30.");
    const c = (a as unknown as { claims: Array<{ label: string; aiLabel: string; overridden: boolean }> }).claims[0]!;
    return { pass: c.label === "insufficient" && c.aiLabel === "supported" && c.overridden, got: `label ${c.label}, model proposed ${c.aiLabel}, overridden ${c.overridden}` };
  });

  const isolation = { checks: 0, leaks: 0 };
  await add("P-11", "tenant isolation", "no access across projects or without membership", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const x = body<{ exportId: string }>(await postExport(w.deps, bearer("rev"), "o1", "p1", json({ assessmentId: a.id, format: "markdown", expectedVersion: a.reviewVersion }), key("exp")));
    await drain(w);
    const attempts: Array<[string, number]> = [];
    attempts.push(["read assessment as a reviewer of another project", (await getAssessmentHandler(w.deps, bearer("rev2"), "o1", "p2", a.id)).status]);
    attempts.push(["read assessment by project path without membership", (await getAssessmentHandler(w.deps, bearer("rev2"), "o1", "p1", a.id)).status]);
    attempts.push(["read assessment as a stranger", (await getAssessmentHandler(w.deps, bearer("stranger"), "o1", "p1", a.id)).status]);
    attempts.push(["download export as a reviewer of another project", (await getExportDownload(w.deps, bearer("rev2"), "o1", "p2", x.exportId)).status]);
    attempts.push(["download export by project path without membership", (await getExportDownload(w.deps, bearer("rev2"), "o1", "p1", x.exportId)).status]);
    attempts.push(["download export as a contributor", (await getExportDownload(w.deps, bearer("obs1"), "o1", "p1", x.exportId)).status]);
    attempts.push(["read assessment as a contributor", (await getAssessmentHandler(w.deps, bearer("obs1"), "o1", "p1", a.id)).status]);
    const denied = attempts.filter(([, status]) => status === 404 || status === 403 || status === 401);
    isolation.checks += attempts.length; isolation.leaks += attempts.length - denied.length;
    const own = await getA(w, a.id); // the legitimate reader still works
    return { pass: denied.length === attempts.length && own.id === a.id, got: attempts.map(([, s]) => `${s}`).join(","), note: attempts.map(([n, s]) => `${n}: ${s}`).join("; ") };
  });

  return {
    results, citations, invalidOutputs: invalid, isolation,
    latency: { p50: percentile(results.map((r) => r.ms), 50), p95: percentile(results.map((r) => r.ms), 95), n: results.length },
  };
}
