// Held-out scoring of incident triage on the ORGANISERS' synthetic data (fixtures/hackathon/, fictional).
// Usage: node scripts/eval-triage.mjs mock|live      (bundled and run by `npm run eval-triage -- mock|live`)
// - Split: sha256(incident_id) first byte < 77 => holdout (about 30%). The mock's keyword rules were written from the DEV split only.
// - Input to the provider is the incident DESCRIPTION only. The filed category, severity, reporter type and flags are never sent.
// - Gold is the dataset's own `category` and `severity_0_4` columns. They are synthetic labels, not human judgements.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { TriageOutputSchema, TRIAGE_CATEGORIES } from "@evidencegap/contracts";
import { MockProvider } from "../apps/functions/src/providers/mock.ts";
import { OpenAiProvider } from "../apps/functions/src/providers/openai.ts";

const mode = process.argv[2] ?? "mock";
if (mode === "live") for (const l of readFileSync(new URL("../apps/functions/.env.local", import.meta.url), "utf8").split("\n")) { const m = /^(\w+)=(.*)$/.exec(l); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
const provider = mode === "live" ? new OpenAiProvider({ apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL }) : new MockProvider();

const [head, ...lines] = readFileSync(new URL("../fixtures/hackathon/incident_reports_synthetic.csv", import.meta.url), "utf8").trim().split(/\r?\n/);
const cols = head.split(",");
const rows = lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], v])));
const isHoldout = (r) => parseInt(createHash("sha256").update(r.incident_id).digest("hex").slice(0, 2), 16) < 77;
const dev = rows.filter((r) => !isHoldout(r)), hold = rows.filter(isHoldout);

// Concurrency-limited map
async function pmap(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }

const t0 = Date.now();
let invalid = 0, errors = 0;
const preds = await pmap(hold, mode === "live" ? 6 : 8, async (r) => {
  try {
    const parsed = TriageOutputSchema.safeParse(await provider.triageIncident({ text: r.description }));
    if (!parsed.success) { invalid++; return null; }
    return parsed.data;
  } catch { errors++; return null; }
});
const secs = (Date.now() - t0) / 1000;

const cats = [...TRIAGE_CATEGORIES];
const gold = hold.map((r) => ({ category: r.category, severity: Number(r.severity_0_4) }));
const ok = preds.map((p, i) => (p ? { p, g: gold[i] } : null)).filter(Boolean);
const catAcc = ok.filter((x) => x.p.category === x.g.category).length / hold.length;
const per = cats.map((c) => {
  const tp = ok.filter((x) => x.p.category === c && x.g.category === c).length, fp = ok.filter((x) => x.p.category === c && x.g.category !== c).length;
  const fn = hold.filter((_, i) => gold[i].category === c).length - tp;
  const n = tp + fn, pr = tp + fp ? tp / (tp + fp) : null, rc = n ? tp / n : null;
  return { category: c, n, precision: pr, recall: rc, f1: pr && rc ? (2 * pr * rc) / (pr + rc) : pr === null || rc === null ? null : 0 };
});
const macroF1 = per.filter((x) => x.n > 0 && x.f1 !== null).reduce((a, x) => a + x.f1, 0) / per.filter((x) => x.n > 0).length;
const sevExact = ok.filter((x) => x.p.severity === x.g.severity).length / hold.length;
const sevWithin1 = ok.filter((x) => Math.abs(x.p.severity - x.g.severity) <= 1).length / hold.length;
const mae = ok.reduce((a, x) => a + Math.abs(x.p.severity - x.g.severity), 0) / ok.length;
// Baselines for severity: the dev split's majority severity per true category (an oracle that already knows the category) and one global majority.
const mode_ = (a) => { const m = {}; a.forEach((x) => (m[x] = (m[x] ?? 0) + 1)); return Number(Object.entries(m).sort((x, y) => y[1] - x[1])[0][0]); };
const byCat = Object.fromEntries(cats.map((c) => [c, dev.filter((r) => r.category === c).map((r) => Number(r.severity_0_4))]));
const catMajority = Object.fromEntries(cats.map((c) => [c, byCat[c].length ? mode_(byCat[c]) : 2]));
const globalMajority = mode_(dev.map((r) => Number(r.severity_0_4)));
const oracleExact = hold.filter((_, i) => catMajority[gold[i].category] === gold[i].severity).length / hold.length;
const globalExact = hold.filter((_, i) => globalMajority === gold[i].severity).length / hold.length;
// Urgent triage: does it find the severity 3-4 reports?
const hi = (s) => s >= 3;
const hiTp = ok.filter((x) => hi(x.p.severity) && hi(x.g.severity)).length, hiFp = ok.filter((x) => hi(x.p.severity) && !hi(x.g.severity)).length, hiFn = hold.filter((_, i) => hi(gold[i].severity)).length - hiTp;
const confusion = {}; ok.filter((x) => x.p.category !== x.g.category).forEach((x) => { const k = `${x.g.category} -> ${x.p.category}`; confusion[k] = (confusion[k] ?? 0) + 1; });

const f = (n) => (n === null ? "n/a" : (n * 100).toFixed(1) + "%");
const result = {
  generatedAt: new Date().toISOString(), provider: { mode: provider.mode, model: provider.model }, devCount: dev.length, holdoutCount: hold.length, invalid, errors, seconds: Number(secs.toFixed(1)),
  category: { accuracy: catAcc, macroF1, perCategory: per }, severity: { exact: sevExact, within1: sevWithin1, mae, oracleCategoryMajorityExact: oracleExact, globalMajorityExact: globalExact },
  urgent3to4: { precision: hiTp + hiFp ? hiTp / (hiTp + hiFp) : null, recall: hiTp + hiFn ? hiTp / (hiTp + hiFn) : null, n: hiTp + hiFn }, confusion,
};
writeFileSync(new URL(`../docs/triage-eval-${mode}.json`, import.meta.url), JSON.stringify(result, null, 2));
console.log(`provider ${provider.mode}/${provider.model}  holdout ${hold.length} (dev ${dev.length})  invalid ${invalid}  errors ${errors}  ${secs.toFixed(1)}s`);
console.log(`category accuracy ${f(catAcc)}  macro-F1 ${f(macroF1)}`);
for (const x of per) console.log(`  ${x.category.padEnd(22)} n=${String(x.n).padStart(3)}  P ${f(x.precision).padStart(6)}  R ${f(x.recall).padStart(6)}`);
console.log(`severity exact ${f(sevExact)}  within-1 ${f(sevWithin1)}  MAE ${mae.toFixed(2)}  | baselines: known-category majority ${f(oracleExact)}, global majority ${f(globalExact)}`);
console.log(`urgent (3-4): precision ${f(result.urgent3to4.precision)} recall ${f(result.urgent3to4.recall)} (n=${result.urgent3to4.n})`);
console.log("confusions:", JSON.stringify(confusion));
