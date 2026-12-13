# #AI4Elections Hackathon: where EvidenceGap stands on Track 5

Source: the organisers' public repository (Rise Networks AI Labs, `-AI4Elections-Hackathon`), read on 2026-11-24 through the GitHub API: README, general rules, Track 5 brief, onboarding guide, templates, data dictionary. Nothing was cloned or run from it. Treat its content as the organisers' reference material; confirm dates and rules with the organisers, because several items there say "to be confirmed".

Dates from the onboarding guide: sprint 28 Nov to 13 Dec 2026; **submission due 13 Dec 2026** (final time to be confirmed); Demo Day 15-16 Dec; finale 16 Dec. Teams are 2 to 4 people and cannot change after kickoff.

## Fit with the Track 5 brief ("Election Observation and Citizen Accountability")

| Brief item | EvidenceGap today |
|---|---|
| 5C Evidence hygiene: verifiable evidence (timestamps, hashes) without exposing identities | Strong fit. Every submission gets a SHA-256, immutable revisions, event time kept separate from receipt time, pseudonymous sources, audit hash chain. |
| 5B Incident triage | Partial. Claims and relationships are reviewed by humans; there is no severity or category triage yet. |
| 5A Offline-first multilingual observer checklist | Not built. Web only, English only, needs a connection. |
| 5D Public information access | Not built. |
| 5E Feedback loop (reporter sees report was received and handled) | Partial. A contributor sees their own submissions' processing status, not how a report was handled. |
| Success criterion: auditability | Strong (audit trail, append-only decisions, exports re-validated). |
| Success criterion: reporter safety (anonymity, minimisation, deletion) | Good. Pseudonym only, no filenames stored, permanent deletion with ledger. Reporter identity is still the account email for contributors; see gaps. |
| Success criterion: triage accuracy, completeness and time-to-file, works offline | Not measured / not built. |

## Red lines and non-negotiables, checked against the build

| Rule | Status |
|---|---|
| No publishing unverified accusations naming individuals | **Gap.** Source text can contain names and is shown to reviewers and copied into exports. Needs a visible warning and an export-time check that flags personal names, and the exports already state "not independently verified". |
| No collection of reporter identity by default | Source is a pseudonym field, but contributors sign in with an email. Say so plainly in the safety statement; consider anonymous submission tokens. |
| No location precision that endangers observers | OK: polling-unit codes only, no GPS. |
| Nonpartisan; humans decide; no declaring results | Designed in (suggestions only, no validity/fraud/winner claims, `out_of_scope` label). |
| Synthetic / public / authorised data only | Demo is synthetic. The live OpenAI provider must only ever receive synthetic text. |
| No live systems | None touched. |
| Working prototype that runs from the README | Runs locally with `npm run dev`; needs Node, Java and the Firebase emulators. A reviewer without those cannot run it; add a one-command path and a hosted demo (needs your approval and billing). |
| Disclose AI-tool assistance in docs | Required by the code of conduct. Drafted in the submission files: built with Claude Code; optional live provider is OpenAI GPT-5.5. |

## Data they provide (downloaded 2026-11-24 with the owner's approval; first run in docs/HACKATHON_DATA_RUN.md)

`incident_reports_synthetic.csv` (400 rows), `polling_units_synthetic.csv` (900), `logistics_deliveries_synthetic.csv` (300), plus others for other tracks. IDs are `SIM-#####` (five digits). **Compatibility gap (fixed 2026-11-24):** the mock extractor and scope grammar read codes shaped like `PU-001` (two to four digits), so `SIM-00129` would not be read. The live provider has no such limit, but the mock grammar and the plan CSV format need widening. `anomaly_labels_HELD_OUT.csv` is for Track 2; do not use it to tune anything.

## Submission package versus what exists

| Required | State |
|---|---|
| Working prototype | Yes, local only |
| Public repo forked from the hackathon template, open licence | **Not done.** The project is not in git, there is no LICENSE, and publishing is your decision (repo name, licence, whether it contains `.env.local`: it does not, it is git-ignored). |
| Problem statement (1 page) | Not written (README and PRD exist; needs a one-pager) |
| Methodology | Partly in docs/AI_PIPELINE.md and docs/EVALUATION.md |
| Evidence: metrics, test-set description, screenshots, failure cases | The eval report exists but measures the mock only. A live-model run on their incident data is the missing evidence. |
| Model/System Card, Safety and Limitations, Data Sheet | Drafted in `submission/` from their templates. Not signed. |
| Demo video, 3 minutes | Not recorded (docs/DEMO_SCRIPT.md is the script base) |

## Suggested order for the 19 days left

1. Widen location-code handling (mock grammar, plan CSV) so `SIM-#####` works; add tests.
2. Import their polling units as a coverage plan and a sample of incident reports as evidence, locally, and run the live provider on them. Record results and failure cases honestly in the eval report.
3. Add the unverified-accusation guard (names warning at review and export) and anonymous submission option.
4. Basic incident triage view (category and severity suggestions, human confirmed) to cover 5B.
5. One-command run path and README for a reviewer; hosted demo only if you approve billing.
6. Fill and sign the submission documents; record the demo; publish the repo.

Not covered and not planned unless you want it: offline-first mobile checklist, multilingual forms, public-information search.
