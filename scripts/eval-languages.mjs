// Per-language smoke check of claim extraction on fixtures/eval/multilingual.json (20 AI-written sentences, NOT native-checked).
// Usage: npm run eval-languages -- mock|live. Reports, per language: claim found, location code right, event type right, and any time invented.
import { readFileSync, writeFileSync } from "node:fs";
import { ExtractClaimsOutputSchema } from "@evidencegap/contracts";
import { spanMatchesQuote } from "@evidencegap/domain";
import { MockProvider } from "../apps/functions/src/providers/mock.ts";
import { OpenAiProvider } from "../apps/functions/src/providers/openai.ts";

const mode = process.argv[2] ?? "mock";
if (mode === "live") for (const l of readFileSync(new URL("../apps/functions/.env.local", import.meta.url), "utf8").split(/\r?\n/)) { const m = /^(\w+)=(.*)$/.exec(l); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
const provider = mode === "live" ? new OpenAiProvider({ apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL_EXTRACT ?? process.env.OPENAI_MODEL }) : new MockProvider();
const { cases } = JSON.parse(readFileSync(new URL("../fixtures/eval/multilingual.json", import.meta.url), "utf8"));

const rows = [];
for (const c of cases) {
  let claims = [], failed = null;
  try {
    const out = ExtractClaimsOutputSchema.parse(await provider.extractClaims({ revisionText: c.text, language: c.lang }));
    if (!out.claims.every((x) => spanMatchesQuote(c.text, x.span, x.quote))) throw new Error("citation mismatch");
    claims = out.claims;
  } catch (e) { failed = String(e.message ?? e).slice(0, 60); }
  const mine = claims.filter((x) => x.quote.includes(c.gold.locationCode) || x.structured.locationCode === c.gold.locationCode);
  const loc = mine.some((x) => x.structured.locationCode === c.gold.locationCode);
  const ev = c.gold.eventType === null ? mine.every((x) => x.structured.eventType !== "opening" && x.structured.eventType !== "closing") : mine.some((x) => x.structured.eventType === c.gold.eventType);
  rows.push({ id: c.id, lang: c.lang, failed, found: mine.length > 0, loc, ev: mine.length > 0 && ev, invented: claims.some((x) => x.structured.eventTime !== null) });
}
const per = {};
for (const r of rows) { const p = (per[r.lang] ??= { n: 0, found: 0, loc: 0, ev: 0, invented: 0, failed: 0 }); p.n++; p.found += r.found; p.loc += r.loc; p.ev += r.ev; p.invented += r.invented; p.failed += r.failed ? 1 : 0; }
const result = { generatedAt: new Date().toISOString(), provider: { mode: provider.mode, model: provider.model }, perLanguage: per, rows };
writeFileSync(new URL(`../docs/language-eval-${mode}.json`, import.meta.url), JSON.stringify(result, null, 2));
console.log(`provider ${provider.mode}/${provider.model}  (n = 5 per language; smoke test only)`);
for (const [l, p] of Object.entries(per)) console.log(`  ${l.padEnd(4)} n=${p.n}  claim found ${p.found}/${p.n}  location right ${p.loc}/${p.n}  event type right ${p.ev}/${p.n}  invented time ${p.invented}  failed ${p.failed}`);
