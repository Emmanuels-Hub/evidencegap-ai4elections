# Evaluation plan
## Separate three suites
1. Deterministic domain tests: coverage, permissions, revisions, idempotency and snapshot invalidation.
2. Model evaluation: extraction, relationship suggestions and conclusion assessment against labelled cases.
3. Reviewer usability: task completion, time, error detection and interpretation of uncertainty.

## Seed set and expansion
Included fixtures are smoke cases, not a statistically convincing benchmark. Expand to at least 120
independently labelled cases before claiming model quality: 30 extraction, 30 relationships, 40 conclusions,
20 adversarial/edge cases. Split by scenario/source family, not individual paraphrase, to prevent leakage.
Keep 20% untouched holdout. Two reviewers label difficult cases and reconcile disagreements. Document
label definitions, disagreement rate and synthetic-generation limitations. Protect gold labels from inference.

## Metrics
- Extraction field exact-match/F1 with missing-field handling and location/time errors separately.
- Contradiction precision and recall, confusion matrix and count of non-overlapping-time false positives.
- Duplicate candidate precision; do not evaluate automatic source independence because we do not establish it.
- Conclusion macro-F1 over supported/contradicted/mixed/insufficient/out_of_scope; unsupported-as-supported
  errors reported separately with examples. Critical universal-scope cases must all pass.
- Citation exact-slice validity must be 100% after validator; relevance evaluated by human labels.
- Coverage exactness 100% on deterministic fixtures.
- Latency p50/p95, failure rate, cost per 100 reports and per conclusion on specified hardware/provider.
- Paired reviewer-time test: same task difficulty, counterbalanced order, no reuse of remembered scenarios.

## Release gates
No cross-tenant leak or invalid citation accepted. No critical universal unsupported claim passes as
supported. Target contradiction precision ≥0.90; report recall and sample size, do not optimise by returning
no suggestions. If a noncritical target is unmet, disable affected automation and retain manual workflow.
Human approval does not excuse exposing dangerous unsupported claims as final system facts.
Store run metadata: git SHA, dataset SHA, prompt version, model, provider, time, latency/cost and failures.
Never present seed-fixture success as independent evidence of live model performance.

## Current implementation (M6, 2026-11-12)
`npm run eval` runs `tests/evaluation`: 130 hand-written synthetic cases in `fixtures/eval` (30 extraction, 30 relationship, 60
conclusion of which 20 adversarial or edge, 10 coverage), split by scenario family into dev and holdout, with the label rules in
`fixtures/eval/README.md`. It exercises the mock provider and the deterministic rules directly, plus API-level checks for citation
validity, rejection of invalid model output and tenant isolation. It writes `docs/EVAL_REPORT.md` and `docs/eval-report.json` and
fails if a release gate fails. Gates: no critical universal-scope claim labelled supported; citation exact-slice validity 100%;
every invalid model output rejected with no verdict stored; exact coverage on the deterministic fixtures; no fabricated event
time in extraction; no isolation leak; gold labels never reach the system; dataset integrity. Contradiction precision (target
0.90), macro-F1 and the other metrics are reported, not asserted.

What it does NOT do: it is not independently labelled (single author, no disagreement rate), the holdout is not blind, the sample
is too small for confidence intervals, and it says nothing about a live model (there is none): latency and cost are not
measured, and the reviewer-time, usability and calibration studies have not been run. The 60 s provider timeout is not exercised.
