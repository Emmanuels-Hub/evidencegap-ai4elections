# Product requirements
## Purpose
EvidenceGap helps observation teams evaluate whether draft findings are justified by their submitted
evidence. It identifies missing observations, possible duplication and conflicting reports, then
organises follow-up. EvidenceGap assesses evidentiary support, not objective truth or election validity.

## Users and jobs
| Persona | Job | Success signal |
|---|---|---|
| Coordinator | Establish expected coverage and allocate follow-up | Gaps have owners and due dates |
| Observer/contributor | Submit a report and respond to requests | Submission receipt, visible processing status |
| Analyst | Inspect related reports and draft conclusions | Every suggested assessment has usable citations |
| Reviewer | Accept, revise or reject assessments | Reasons and previous revisions remain traceable |
| Administrator | Manage membership and data handling | Isolation, retention and access are demonstrable |

## Core workflow
Create project → import expected locations/observations → submit evidence → extract and confirm claims →
review relationship suggestions → inspect coverage → check draft conclusion → assign verification →
record review decision → export a reviewed snapshot.

## Requirements
| ID | Priority | Requirement |
|---|---|---|
| EG-01 | P0 | Organisation and project membership; contributor, analyst, reviewer, admin roles |
| EG-02 | P0 | Versioned CSV/JSON coverage-plan import with unique location IDs and expected event/time windows |
| EG-03 | P0 | Text, PDF, JPEG and PNG intake, source metadata, private originals and processing jobs |
| EG-04 | P0 | Proposed atomic claims, exact supporting spans, reviewer confirmation and extraction correction |
| EG-05 | P0 | Exact-upload deduplication plus suggested semantic/source relationships |
| EG-06 | P0 | Possible contradiction detection constrained by location, event, scope and time |
| EG-07 | P0 | Deterministic coverage by expected observations; unknown and not-applicable states |
| EG-08 | P0 | Draft conclusion split into claims and assessed against a frozen evidence snapshot |
| EG-09 | P0 | Verification tasks with owner, due date, evidence links, status and resolution |
| EG-10 | P0 | Separate AI suggestions and human decisions; revision history; stale-state propagation |
| EG-11 | P0 | Reviewed Markdown/JSON export with citations, denominator, limitations and snapshot ID |
| EG-12 | P0 | Synthetic 40-location demonstration and reproducible evaluation harness |
| EG-13 | P0 | Keyboard access, responsive UI, no colour-only meaning and accessible errors |
| EG-14 | P0 | Rate limits, upload validation, tenant isolation, redaction and deletion workflows |
| EG-15 | P1 | Approved live model provider with cost/latency telemetry and outage behaviour |
| EG-16 | P1 | Pilot feedback, retention configuration and recovery exercise |
| EG-17 | P2 | Optional blockchain anchoring of safe batch commitments |
| EG-18 | P2 | Evaluated multilingual input and audio transcription |

P0 means hackathon core, not automatic production readiness. M4 must demonstrate genuine AI once
credentials exist; a fixture provider alone cannot fulfil the real-AI evaluation gate.

## Explicit boundaries
No ballot counting, winner declaration, voter identification, biometrics, party persuasion, public
accusation feeds, automatic source credibility scores, web scraping, live INEC integration or autonomous
publication. No claim that more reports establish truth. No automatic blacklist of reporters.
No mandatory mobile app, native hardware or blockchain dependency in the core.

## Targets (acceptance targets, not achieved metrics)
- Zero cross-project/organisation disclosures in specified access-control tests.
- All displayed citations validated against the referenced immutable text revision.
- Exact coverage counts on fixtures, including time windows and applicable denominator.
- No unsupported universal claims labelled supported in the critical evaluation suite.
- Suggested-contradiction precision target ≥0.90 on a separately labelled evaluation set, with sample size.
- ≥25% lower median review-task time than manual review in a small paired pilot, if a pilot is possible;
  otherwise explicitly report this outcome as unmeasured.
- Proposed baseline: 10 concurrent analysts, 40–500 locations/project, 5,000 reports/project.
  Load-test on a stated environment; no invented scale or latency results.

## User validation
Interview at least three potential reviewers, using synthetic material. Test whether gap definitions,
conclusion categories and follow-up tasks match their process. Record findings and revise the scope.
Do not wait for interviews to scaffold, but do not describe interview assumptions as validated demand.
