# Project status
## Current state
Specification pack complete. Stack changed to all-TypeScript Firebase on 2026-11-12 (ADR-10). M0 foundations
are implemented locally. M1 (evidence vertical slice) is implemented for text submissions; PDF/image intake is
stored but not yet extracted. M2 (plan, claims, coverage), M3 (relationships, verification tasks, evidence eligibility), M4 (conclusion checker), M5 (reviewed exports, accessible responsive interface, browser tests) and M6 (evaluation harness, demo script, clean-setup check) and the locally doable part of M7 (permanent deletion with ledger and restore drill, membership management, reduced polling, audit triage) are implemented locally with the MOCK provider only. EG-15 (approved live provider) is NOT met.
No live AI evaluation, production deployment, user pilot or institutional approval
has occurred. Nothing here is production ready.

## M0 (2026-11-12): done locally
EG-01 (membership and role resolution; no membership admin yet). Backlog B01, B02, B03 done locally.
Monorepo (`apps/web`, `apps/functions`, `packages/contracts`, `packages/domain`, `infra`, `tests`); Firestore and
Storage rules (client writes denied; audit reviewer+; internal collections never client-readable); `authorize`
gate (401, 400, 404 non-member, 403 low role); audit hash chain; outbox enqueue; AI provider interface with a
labelled mock and a fail-closed live stub; CI workflow (never run); README quick start.

## M1 progress (2026-11-12)
Requirement IDs touched: EG-03 (text intake working; PDF/image stored only), EG-14 (upload validation, rate
limit, tenant isolation tests; deletion workflow not started), EG-01 (contributor visibility). Acceptance: AT-02,
AT-03, AT-20 and AT-15 covered by tests. Backlog: B04 (as bounded upload, ADR-11), B05 (outbox plus Firestore
trigger dispatcher), B06 partly (evidence list/detail with text view; no original-file download).

Implemented:
- `POST .../evidence` (JSON text or raw file with headers): magic-byte validation, 5 MB cap, strict UTF-8,
  private quarantine blob keyed by SHA-256, Idempotency-Key required (same key+body replays, different body
  409), duplicate content under a new key adds a receipt but no second evidence/job, per-actor rate limit
  (10/min), source stored as `unverified`, audit event, all in one transaction.
- Extraction job (`dispatchJob` Firestore trigger): claim then lease-checked commit, checksum re-verified,
  retries transient storage errors up to 3 attempts, deterministic failures fail immediately with a safe error
  code, manual retry by submitter or analyst+, cancelled if evidence is no longer active, commit aborted if
  eligibility changes mid-flight. `ready` means extracted, not verified.
- `GET .../evidence`, `.../evidence/{id}`, `.../jobs/{id}`, `POST .../jobs/{id}/retry`: contributors see only
  their own; foreign or cross-project IDs return 404; revoked members get 404.
- Web: intake form (text or file) with a per-submission idempotency key, evidence list (polls), detail view
  with source text rendered as inert text, status labels, failure message and Retry.

Commands run and results (2026-11-12, Windows, Node 24.12, Java 22):
- `npm run typecheck` pass; `npm run lint` pass; `npm run build` pass.
- `npm test`: 62 unit tests pass (7 files, including upload validation, submission, idempotency, duplicates,
  rate limit, bad uploads, job success/retry/abort/cancel, tamper detection, visibility and isolation).
- `npm run test:integration`: 14 tests pass on the Firestore emulator (rules, audit concurrency, outbox
  dedupe, concurrent identical submissions create one evidence/job, concurrent replays of one key create one
  effect, keyset pagination).
- Manual against Auth/Firestore/Functions/Storage emulators: text submit 202, replay identical, key reuse 409,
  spoofed PNG-as-text 415, PDF accepted then failed with `extraction_unsupported`, retry endpoint worked, trigger
  extracted text, reviewer saw all and contributor only own, audit lists submitted/extracted/failed. Browser
  as the seeded contributor: submitted a report containing `<script>` and an instruction-like sentence; it
  rendered as inert text with status "Text extracted (not verified)".
- One observation: on the first browser session a detail request hung and the panel stayed on "Loading…"; it did
  not recur after reloading the page and curl through the same Vite proxy was always fast. Cause not
  determined (a dev-server restart was in the console log). Not reproduced, so not fixed.
- Bugs found by tests and fixed in code: whitespace-only text returned 415 instead of 400; (M0) `verifyChain`
  and cursor validation issues.

## M2 progress (2026-11-12)
Requirement IDs touched: EG-02 (plan import), EG-04 (proposed claims, exact spans, confirmation, text correction),
EG-07 (deterministic coverage, N/A, not-applicable), EG-10 partly (separate AI proposals and human decisions with
immutable claim revisions). Acceptance: AT-02, AT-04 (claims side; no assessments exist yet), AT-07, AT-08, AT-11
(provider citation mismatch fails the run), AT-12 pattern (stale review is 409), AT-15, AT-16 (provider failure is a
visible failed job, never a verdict), AT-19. Backlog: B07, B08, B09 done locally.

Implemented:
- Plans: validate/preview (admin, stores nothing), commit as a new immutable version (Idempotency-Key, row-level
  errors, CSV or JSON, explicit UTC offsets, unique location/event/window, max 400 slots), exclusions as a new
  version with mandatory reason; earlier versions untouched. Slot keys are stable across versions.
- Claims: extraction success queues a claim-proposal job through the provider interface; claims are stored as
  `proposed` with exact code-point spans and structured fields (null when unknown). Reviewer (reviewer+) confirms,
  corrects (reason required) or rejects (reason required); expectedVersion required (428), stale is 409; every
  decision appends an immutable claim revision. Analyst+ can correct extracted text: new revision, old claims
  superseded, new proposals queued.
- Coverage (analyst+): applicable expected slots as the stated denominator; distinct slots counted; N/A with a
  reason when nothing is applicable; separate location measure; unmatched observations reported; eligibility
  re-evaluated at read time (accepted claim, current revision, active evidence).
- Web: plan import panel (admin), coverage dashboard with missing and not-applicable lists and admin exclusion
  (analyst+), claim review and text-correction panel in the evidence detail, mock-mode wording throughout.
- `scripts/load-scenario.mjs` (`npm run load-scenario`) drives the real API with the synthetic fixture.

Commands run and results (2026-11-12, Windows, Node 24.12, Java 22):
- `npm run typecheck` pass; `npm run lint` pass; `npm run build` pass.
- `npm test`: 97 unit tests pass (9 files), including the real `fixtures/scenario.json` giving 28/40, 12 missing,
  70%; zero applicable slots giving N/A; duplicates and extra reports not raising the count; window edges
  (end exclusive); plan and CSV validation; the full API flow through memory stores.
- `npm run test:integration`: 18 tests pass on the Firestore emulator, including a 400-slot plan commit in one
  transaction, concurrent plan commits (same key gives one version; different keys serialise), the full
  28/40 flow on real Firestore with a later exclusion (39 applicable, 71.8%), and three reviewers racing on one
  claim (exactly one wins, others get 409).
- Mutation check: removing the eligibility condition from the coverage query made the withdrawn-evidence test
  fail; restored afterwards.
- Manual against Auth/Firestore/Functions/Storage emulators: `load-scenario` reported 28 of 40 (70%) through the
  trigger-driven jobs (about 62 s). Browser as reviewer: coverage 28 of 40; submitted a PU-029 report, saw the
  proposed claim, confirmed it, coverage became 29 of 40 (72.5%). Browser as admin: plan panel visible, marked
  PU-040 not applicable, plan version 2, denominator 39, 29 of 39 (74.4%), reason shown.

## M3 progress (2026-11-12)
Requirement IDs touched: EG-05 (duplicate and shared-origin suggestions on top of the M1 exact-upload dedupe), EG-06
(constrained contradiction suggestions), EG-09 (verification tasks), EG-10 partly (immutable relationship and task
histories), EG-01 (contributor scope for tasks). Acceptance: AT-05, AT-06, AT-12 pattern (stale relationship/task
decisions are 409), AT-14 (resolving without a resolution is 422), AT-18, AT-20 pattern. Backlog: B10, B11, B12
done locally; the evidence eligibility endpoint promised in the M2 notes is also done.

Implemented:
- Relationship analysis: `POST relationships/analyse` queues a deterministic job (no model). Possible contradiction
  only for opening/closing between two confirmed claims from different evidence, same location, same expected
  window, more than 15 minutes apart; agreeing times within 15 minutes give `corroborates` (explicitly not
  independence); similar wording gives `possible_duplicate` or `shared_origin` with a stated "origin not
  established" reason; different locations are never related. Every item carries `independence: not_established`.
  Re-running never duplicates or overwrites a decision; suggestions turn `stale` when a cited claim or its evidence
  changes and then cannot be decided.
- Reviewer decisions on relationships: reviewer+, expectedVersion (428 / 409), reason required to reject, immutable
  revisions. Accepting changes no count.
- Tasks: analyst+ create (Idempotency-Key), assignee must be an active member of the same project, evidence and
  relationship links validated in-project; contributors see and act only on their own assigned tasks and only see
  links to their own evidence; domain state machine with reasons for cancel/reassign/return/reopen; reviewers
  resolve, assignees submit a resolution for review; every change is a task event and an audit event without task
  text.
- Evidence eligibility: reviewer+ exclude / restore / withdraw with a mandatory reason and version check;
  withdrawn is terminal; queued jobs for ineligible evidence are cancelled.
- Web: related-reports panel (find, accept/reject, stale marking, create task from a suggestion), tasks panel
  (create, start, submit resolution, resolve, return, cancel, reopen), eligibility controls in the evidence detail.

Commands run and results (2026-11-12, Windows, Node 24.12, Java 22):
- `npm run typecheck` pass; `npm run lint` pass; `npm run build` pass.
- `npm test`: 134 unit tests pass (11 files), including the contradiction negatives (queue 09:00 vs 12:00,
  different locations, different windows, unconfirmed claims), the 28 templated synthetic reports giving zero
  suggestions, twenty-style paraphrases giving possible relationships only, the full task state machine and the
  contributor-scope cases.
- `npm run test:integration`: 20 tests pass on the Firestore emulator, including the contradiction flow on real
  Firestore, three reviewers racing on one relationship (one winner, others 409), three roles racing on one task
  version (one winner), and concurrent task creation with one idempotency key (one task).
- Mutation check: removing the one-time-event restriction made the queue test fail; restored.
- Manual against Auth/Firestore/Functions/Storage emulators: load-scenario gave 28 of 40 (70%); the analysis found no
  suggestions among the 28 templated reports; a new PU-001 report at 10:20 against the confirmed 08:30 report
  produced a possible contradiction citing both excerpts (110 minutes apart); as reviewer I created a task from it
  assigned to the demo contributor and accepted the suggestion; as the contributor I saw only "My tasks" (no analyst
  panels, no links to evidence I did not submit) and an empty-resolution submit showed the 422 error, while a real
  resolution moved the task to "Resolution submitted (awaiting reviewer)".
- One observation: on one run the Functions emulator failed to load definitions (10 s discovery timeout) when the
  emulators, Vite and a script were all started at once on a busy machine; a clean restart loaded normally. Not
  investigated further, so the cause (cold start under load) is a guess.
- Bugs found by tests and fixed in code: the task service passed `expectedVersion` into the state machine, which made
  every contributor update a 403.

## M4 progress (2026-11-12)
Requirement IDs touched: EG-08 (conclusions split into atomic claims, assessed against a frozen snapshot), EG-10 (AI
suggestions and human decisions are separate; revision history; stale/invalidated propagation), EG-15 NOT met (no
live provider; mock only, so cost/latency telemetry and outage behaviour against a real vendor are untested).
Acceptance: AT-09, AT-10, AT-11, AT-12, AT-13 (invalidation side; export blocking arrives with M5), AT-15, AT-16.
Backlog: B13 and B14 done locally with the mock; B15 done.

Implemented:
- Provider adapter: `splitConclusion` and `assessClaim` added to the single interface; mock is deterministic and labelled
  (mode, model `mock-deterministic`, prompt `mock-assess-v1` are stored with every assessment); live is a fail-closed stub.
- Deterministic scope engine (`packages/domain/src/conclusions.ts`): universal / listed / existential quantifiers,
  at / by / after time rules, stated-number cross-check, unresolved-contradiction handling, missing slots as unknown. The
  evidence rules decide the label; a differing model label is recorded and overridden. Out-of-scope vocabulary (winners,
  fraud, validity, fairness, identities) is never evaluated.
- Assess job: freeze snapshot (SHA-256 manifest of confirmed observations, plan version, conflicts), split, compute facts,
  call the provider with excerpts, validate strictly (schemas, mode label, citations as exact slices of snapshot
  revisions; one bad citation rejects the run and stores no verdict), then store claims, limitations and provider metadata.
  Provider failures retry up to 3 times, then fail visibly with Retry; manual retry now also works for assessment and
  relationship jobs (a bug: it previously assumed every job had an evidenceId).
- Freshness recomputed on every read: `invalidated` when a cited revision stops backing an eligible observation,
  `stale` for other relevant changes (new or changed observations, plan change, contradiction set), else `fresh`.
- Review: reviewer+, append-only decisions, expectedVersion (428 / 409), accept/revise only when fresh, reject always,
  reason required for revise and reject, "supported" can never be set beyond the rules.
- Web: conclusion checker (draft, check, result with label word plus symbol, rationale, counts, limitations, cited
  excerpts, mock-provider banner, freshness banner, decisions, accept / revise / reject, Retry on failed runs).

Commands run and results (2026-11-12, Windows, Node 24.12, Java 22):
- `npm run typecheck` pass; `npm run lint` pass; `npm run build` pass.
- `npm test`: 183 unit tests pass (13 files). Includes the fixture cases C01, C02, C08, C09, C10, C11-style failure and
  freshness cases through the whole API, the model-abuse cases (forged and out-of-snapshot citations, extra properties,
  wrong mode, a model that insists on "supported", injected instructions) and the review rules.
- `npm run test:integration`: 22 tests pass on the Firestore emulator, including the full 28/40 conclusion flow on real
  Firestore (All 40 = insufficient, PU-001..028 = supported with citations, three reviewers racing on one assessment give
  one decision and two 409s, withdrawal of a cited source invalidates while keeping the decision) and concurrent
  assess requests with one Idempotency-Key giving one assessment.
- Mutation checks: letting the model label win broke 4 tests; skipping citation validation broke the AT-11 test.
  Both restored afterwards.
- Real-Firestore catch: the snapshot manifest originally stored observations as nested arrays, which Firestore rejects.
  Fixed (small maps) and the in-memory test store now rejects nested arrays too, so tests cannot hide that class again.
- Manual against Auth/Firestore/Functions/Storage emulators and the browser as the demo reviewer: "All 40 polling units
  opened at 08:30." gave Insufficient evidence (28 supporting, 12 without observation, no "Supported" option in Revise);
  "Reports for PU-001 to PU-028 state opening at 08:30. The election was free and fair." split into Supported (3 citations)
  and Out of scope (the mock proposed Insufficient and the override was shown); I accepted it; withdrawing one cited
  source changed it to INVALIDATED with Accept and Revise hidden, Reject kept, the earlier acceptance and the original
  label preserved; a re-assessment then gave Insufficient (27 supporting, 1 without observation) as a new, separate
  assessment.
- Bugs found and fixed during the browser check: the assessment view never refreshed, so a reviewer could keep seeing
  "Fresh" after invalidation (it now refreshes every 5 s); manual retry of non-extraction jobs.
- Observation: once, a browser POST (re-assess) stayed pending until I reloaded the page, while curl against the same
  server answered in under a second; this is the second time a browser request hung through the Vite dev proxy
  (see M1). Cause not determined (suspect the dev proxy or connection limits under many polling components); not
  reproduced after reload, so not fixed. Polling is frequent (4-6 s per panel) and would be worth reducing.

## M5 progress (2026-11-12)
Requirement IDs touched: EG-11 (reviewed Markdown/JSON export with citations, denominator, limitations, snapshot ID and
validation status; invalidation on withdrawn sources) done locally; EG-13 (keyboard access, responsive UI, no
colour-only meaning, accessible errors) built and checked by automation for the flows listed below, not yet by a human
accessibility audit. Acceptance: AT-13 (source withdrawn after review: export blocked and invalidated), AT-17
(keyboard-only review at 390 px and 1440 px). Backlog: B16 and B17 done locally.

Implemented:
- Exports (ADR-15): `POST/GET exports`, `GET exports/{id}`, `GET exports/{id}/download` (reviewer+). Only the CURRENT
  accept or revise decision of a FRESH assessment can be exported; the request pins the decision version. Validity is
  checked at request, at build start, again just before publishing, and on every read and download, so invalidation is
  immediate and needs no background job. Files are built from the frozen snapshot, stored privately with a SHA-256 that
  is verified on download, and served as `Cache-Control: private, no-store` attachments with an audited download. Each
  file states snapshot ID and hash, generation time, validation checks, provider mode (mock-made exports say so), data
  mode, coverage with its denominator (N/A never 0% or 100%), the reviewer's labels beside the system's, cited
  excerpts, and that downloaded copies cannot be recalled. Markdown escapes all structure and HTML.
- Interface: hash routes with role-aware navigation (contributors see only My submissions and My tasks), skip link,
  focus moved to the main region only when the user navigates, labelled landmarks, evidence rows as links, tables in
  labelled scroll regions, 44 px targets, 3 px focus ring, text-plus-symbol states, reduced-motion support, retry buttons
  on load errors, disabled controls that say why, an error boundary, an audit screen for reviewers, export controls on
  reviewed assessments. Design tokens are CSS variables; a unit test reads the stylesheet and checks every text and
  focus colour pair against WCAG AA.
- `npm run e2e` is real: it builds the functions, starts fresh Auth/Firestore/Functions/Storage emulators, seeds the
  synthetic users and the 40-location scenario through the API, starts Vite and runs Playwright against the installed
  Chrome with axe-core (WCAG 2.0, 2.1 and 2.2 A and AA rules).

Commands run and results (2026-11-12, Windows, Node 24.12, Java 22, Chrome installed locally):
- `npm run typecheck` pass; `npm run lint` pass; `npm run build` pass.
- `npm test`: 227 unit tests pass (16 files), including the export document and Markdown-injection tests, the full export
  API flow (request rules, build, download, revoked source before, during and after the build, newer decision, excluded
  source, tampered file, access control) and the contrast checks.
- `npm run test:integration`: 23 tests pass on the Firestore emulator, including the export flow on real Firestore
  (concurrent identical requests give one export; withdrawal invalidates once and is audited once).
- `npm run e2e`: from a cold start (fresh emulators) 4 browser tests pass, exit code 0: (1) reviewer at 1440 px: coverage
  28 of 40 (70%), draft and check two conclusions, accept, export Markdown, download and read the file, withdraw a cited
  source, see the assessment INVALIDATED with Accept gone and the export Invalidated and no longer downloadable, audit
  trail shows export.requested/built/downloaded/invalidated and no draft wording; (2) contributor at 390 px: only their
  two screens, forbidden route redirects, typed text survives a network failure, retry creates one submission, no
  horizontal overflow; (3) and (4) keyboard-only review at 390 px and 1440 px: sign in, skip link, navigate, draft,
  check, accept, export, focus ring at least 3 px, every control at least 44 px, no overflow. axe-core reported no
  violations on the pages scanned.
- Mutation checks: skipping the per-download re-validation broke a test; skipping the pre-publish check initially
  survived (the read-time check hid it), so the test was strengthened to inspect the stored record and now fails on that
  mutation; shrinking buttons to 30 px failed the keyboard test with 17 controls listed. All restored afterwards.
- Bugs found by the browser tests and fixed: focus was being moved to the main region on page load (breaking Tab order);
  the audit screen crashed the whole page because `Intl` rejects `dateStyle` combined with `timeZoneName` (now fixed, and
  an error boundary shows a message instead of a blank page). Test-side slips fixed: an ambiguous locator, a race on the
  audit table, and a helper default parameter that supplied an Idempotency-Key when none was meant.
- A leftover emulator process kept port 9099 after one failed run and blocked the next start until I stopped it; the
  cold-start run afterwards started and shut down cleanly. The earlier dev-proxy hang was not seen in any browser run
  this milestone, but its cause is still unknown.

## M6 progress (2026-11-12)
Requirement IDs touched: EG-12 (synthetic 40-location demonstration and reproducible evaluation harness). Backlog: B18 (eval runner,
holdout, results report, metric definitions, critical-gate evidence) and B19 (demo script, reproducible setup) done locally. EG-15 stays
unmet: no live provider exists, so nothing below measures a language model.

Implemented:
- Dataset `fixtures/eval` (README with label rules and honest provenance): 130 hand-written synthetic cases (30 extraction, 30
  relationship, 60 conclusion of which 20 adversarial or edge, 10 coverage), split by scenario family (holdout 23% / 20% / 27%).
- `npm run eval` (`tests/evaluation`): strips gold from every input and asserts it, runs the mock extractor, relationship rules,
  conclusion pipeline, coverage and API-level checks (citations, invalid model output, provider failure, tenant isolation), records
  dataset hashes, prompt versions, provider, timing and every failing case, writes `docs/EVAL_REPORT.md` and `docs/eval-report.json`,
  and fails if a release gate fails (8 gates). Targets that are not gates (contradiction precision >= 0.90) are reported, not asserted.
- `npm run verify-setup`: copies the working tree to a clean temporary directory (no node_modules, build output, logs or env files) and
  runs install-from-lockfile, typecheck, lint, tests, build, eval, emulator tests and the browser flow there; writes
  `docs/CLEAN_SETUP_REPORT.md`.
- `docs/DEMO_SCRIPT.md` rewritten to match the real screens and to say what is mock, synthetic and not yet built.

Results of the final run (2026-11-12, mock provider, `docs/EVAL_REPORT.md` has the full tables and every failing case):
- Release gates: all 8 pass. Critical universal-scope cases 28, violations 0; unsupported-as-supported errors 0; citation exact-slice
  validity 3/3 (a tiny sample: the mock cites at most 3 excerpts); 8/8 invalid or failed model runs rejected with 0 verdicts stored;
  coverage exact 10/10; fabricated event times 0; isolation 7/7 denied.
- Conclusion labels: atomic-claim macro-F1 0.962, accuracy 94.0% over 67 atomic claims, dev 100% and holdout 75% of cases; all 4
  misses are under-claims (the safe direction: a supportable claim left "insufficient" because the mock grammar would not read a
  phrase such as "Most", a parenthetical, a script tag or Arabic commentary).
- Relationship suggestions: 30/30, contradiction precision 1.000 and recall 1.000 (7 gold positives). Read this as "the author wrote
  cases the rules can classify", NOT as evidence of general quality.
- Extraction (regex mock): case pass rate 66.7% (dev 78.3%, holdout 28.6%); claim recall 96.3% (26/27), precision 81.3%, 6
  over-extracted sentences; event type exact 20/26 (closing events are not recognised), time exact 22/24; paraphrases ("half past
  eight", "doors open") fail as designed.
- Latency: sub-millisecond per case in process; cost and token use are not applicable to the mock.

What the first runs found, and what I changed (the holdout was read after the first run and is therefore not blind):
- First run failed two gates. G1: "PU-001 to PU-005 opened on time." (no on-time standard) and holdout case C-040 "All polling units
  generally opened punctually." were labelled SUPPORTED because the mock grammar silently dropped constraints it could not read, a
  genuine over-support defect. Fix: the grammar now fails closed (any word it does not understand, any negation, "on time" without a
  stated standard, an implausible count all leave the claim unscoped, hence "insufficient"), with regression tests in
  `tests/unit/mock-grammar.test.ts`. A mutation check (removing that guard) turns G1 red on C-040.
- "All 400000 polling units ..." made the mock emit a count the output schema rejects; the harness first crashed instead of recording
  it. The adapter now records a rejected output as a failed run (as the real pipeline does) and the grammar rejects such counts.
- Dataset labelling errors of mine, corrected after seeing the output: X-013 (the sentence states its time, so a time is expected) and
  X-014 (a sentence saying an event happened is a claim even with no time; my own written rule). One code bug fixed after the first
  run: the mock's date pattern was case-sensitive ("ON 1 DECEMBER"). These corrections moved some numbers in the system's favour and
  are listed here so they are not mistaken for tuning to the holdout.
- Not changed on purpose: closing-event recognition, paraphrase handling, and the over-extraction of sentences containing digits.
  They are measured weaknesses.

Clean setup: `npm run verify-setup` passed every step in a clean copy of the working tree on 2026-11-12: `npm ci` 202 s, typecheck, lint, 233 unit tests, build, eval, emulator tests (106 s) and the cold-start browser flow with a reviewed export (228 s), all from the lockfile and the documented scripts (details in `docs/CLEAN_SETUP_REPORT.md`). This is a copy of the working tree, not a git clone (the project is not under git); it ran on one Windows machine with Node 24.12, Java and Chrome installed locally, used the network for `npm ci`, and used the mock provider and synthetic data only.

## M7 local work (2026-11-12)
Scope: only what needs no owner decision. Pilot readiness (approved region, retention policy, real data, live provider, load tests,
user feedback) is NOT done.
- Permanent deletion (ADR-16): admin request with typed confirmation, immediate hiding, resumable purge, redaction of cited quotes,
  tombstone and minimal ledger, restore drill by ledger replay (logical, emulator only). Files: `apps/functions/src/services/deletion.ts`,
  `http/m7Handlers.ts`, contracts, `apps/web/src/panels6.tsx`.
- Membership management (admin; add by email, change role, revoke, reactivate, last-admin guard) and an assignee picker for tasks.
  Files: `services/members.ts`, `http/m8Handlers.ts`, `apps/web/src/panels7.tsx`, `panels3.tsx`.
- Polling pauses when the tab is hidden and runs less often (`apps/web/src/poll.ts`).
- Docs: `docs/SECURITY_AUDIT.md`, `docs/RUNBOOK_RESTORE.md`, `docs/HUMAN_REVIEW_CHECKLIST.md`, API_CONTRACT and ADR-16.
- Tests added: `tests/unit/m7-deletion.test.ts` (9), `m7-members.test.ts`, `tests/integration/m7-firestore.test.ts`, rules test for the new
  collections, one browser test for membership and deletion.
Results (run 2026-11-12): typecheck 0 errors; lint clean; unit 252 passed (19 files); eval 8 gates pass; build ok; integration 27 passed
on the last run, but one earlier full-chain run showed a failure in `rules.test.ts` and in one M3 tasks test (under load; the isolated
rerun passed; the cause was not investigated, so treat the integration suite as possibly flaky); `npm run e2e` 5 of 5 passed on a cold start
after fixing three locator errors in the new test (the app was right each time). The first two e2e attempts failed because the Functions
emulator timed out loading (10 s default); `FUNCTIONS_DISCOVERY_TIMEOUT=60` fixed it, and CI sets it. `npm run verify-setup` was re-run after M7 and passed every step (252 unit, 27 integration, 5 e2e; see docs/CLEAN_SETUP_REPORT.md).
Mutation checks: removing blob deletion fails 5 tests, removing quote redaction 2, removing the last-admin guard 3.
Limitations: the restore drill is logical, not a managed Firestore export; purge scans are capped at a few hundred docs per collection;
rules still allow analyst+ client reads of a pending-deletion document (no client SDK ships); deletion does not reach copies already
downloaded (exports) or backups (hence the ledger); no human accessibility, security or labelling review has happened
(`docs/HUMAN_REVIEW_CHECKLIST.md`).

## Known limitations
- The claim extractor is a regex-based MOCK (reads PU-style codes, "opened/opening" and times written as "HH:MM WAT on D Month YYYY"). It is not a model, has no accuracy claim and no evaluation; live provider is not implemented.
- Claims need all of location, event and time to be confirmed; claims without them can only be rejected or corrected.
- Plan `cutoff` filter is not implemented; plans are capped at 400 slots; coverage reads at most 2000 accepted claims.
- Claim supersession on text correction reads claims outside the transaction; coverage re-checks the current revision, so a missed claim still cannot count. Not stress-tested.
- Exports exist only as Markdown and JSON: no PDF, no signing or timestamping, no anchoring. Exported files name the reviewer by their Firebase user ID. Permanent deletion exists since M7.
- Relationship rules are untuned engineering defaults (15 minute tolerance, 0.6 / 0.9 wording thresholds) with no labelled evaluation, so EG-06's precision target is unmeasured. Contradiction suggestions need a confirmed claim with location, event and time and only cover opening/closing; value conflicts (for example queue short vs long at the same time) are not detected.
- Analysis covers the whole project (no evidence filter), at most 500 claims and 200 new suggestions per run, and is started manually (no automatic re-run after new claims).
- Tasks have no due-date UI and no notifications. Membership works only for existing accounts (no invitations).
- Contributors cannot see claims, coverage, relationships or other people's tasks, but there is no UI for contributors to see their own submissions' claim status beyond the evidence list.
- PDF and image text extraction/OCR is not built. Those files are validated and stored privately, then the
  job fails with `extraction_unsupported`. No original-file download endpoint yet.
- No malware scanning. Quarantine only prevents serving or AI use until the job validates the file.
- No retry backoff: a retryable failure is requeued immediately (up to 3 attempts).
- Orphan quarantine blobs are possible if a transaction fails after the upload; no sweeper yet.
- Original filenames are deliberately not stored. Source spans, claims, plan/coverage, relationships,
  conclusions, exports, evidence revisions by users, eligibility changes and deletion are not built (M2+).
- Firestore composite index for contributor list is declared but only verified on the emulator (the emulator
  does not enforce indexes). Hosted behaviour is untested.
- `make` is not installed here; use `npm run <target>`. `npm run e2e` needs Chrome
  (or `E2E_BROWSER` pointing at a Chromium-based browser); the runner now has a POSIX branch (process-group kill) that has NOT been run on Linux or macOS.
  The e2e tests assume fresh emulator data and are not safe to re-run against reused data. CI has never run them.
- CI workflow (now also eval and e2e, with report upload) has never run (project not under git). `npm audit` shows 29 advisories (5 high, 24 moderate), triaged in `docs/SECURITY_AUDIT.md`: none reachable from the deployed bundles by dependency path, none fixed.
- Functions deploy and Hosting rewrite are untested; needs the owner's Blaze project and budget alerts.
- Live provider not implemented (no provider, credentials or processing policy); mock only, so EG-15 is unmet and nothing here shows how a real model behaves. The mock scope grammar is narrow (opening/closing, listed codes or ranges, all N, any, simple times) and no live-model evaluation exists. There is no repair attempt for invalid model output (the run fails). TypeScript pinned at 5.9.3.
- Assessment freshness and snapshots are limited to 2000 confirmed observations and 12 atomic claims per conclusion; claims combining several scopes in one clause are not split or evaluated; relationships and tasks do not feed the label except unresolved contradiction suggestions.
- The conclusion checker needs an explicit reference date and UTC offset per conclusion; there is no project timezone setting yet.
- Accessibility is checked by automation (axe-core on Coverage, an open assessment, Audit, the contributor evidence list and detail, and the conclusions screen at 390 px and 1440 px; contrast, target size, focus ring, overflow and keyboard flows) but NOT by a human or a screen reader. Not yet scanned: Related reports, Tasks, Coverage plan and the reviewer evidence-detail panels. No dark mode. Only Chrome has been tried.
- Contributor-submitted `duplicate` responses hide other users' evidence IDs, but timing/rate behaviour is
  not hardened against probing.

## Next task
Everything left in M7 needs the owner or other people: approved region, Blaze budget alerts and a hosted staging project; a retention and
privacy decision; a pilot partner with approved data; a live provider with a processing policy (then run the live evaluation against the
M6 gates); a second human labeller and a screen-reader review (`docs/HUMAN_REVIEW_CHECKLIST.md`); load tests; and a first real CI run on a
repository. Locally, the next exact task is to re-run `npm run verify-setup`, investigate the earlier integration flake, upgrade the lint
toolchain per `docs/SECURITY_AUDIT.md`, and (if approved) design PDF/image extraction. Do not call anything production ready.

## Decisions needed later
- Firebase project, region and Blaze budget alerts before any hosted staging (owner).
- Real AI provider/account, model identifier, OCR approach and processing-data policy before any real inference (blocks EG-15 and the M6 live evaluation).
- Retention policy, pilot partner and approved data before non-synthetic pilot.
These do not block local implementation with mock AI and synthetic fixtures.

## Update template
Date / milestone / requirement IDs / changed files / commands and outcomes / screenshots or evidence /
known limitations / next exact task. Record failures as failures. Never count planned work as complete.

## OpenAI provider (2026-11-12) — first live run done (small, synthetic only)
`apps/functions/src/providers/openai.ts` implements the live provider with OpenAI Chat Completions and strict JSON-schema output, no tools.
Code computes spans, citation indices and times; quotes not literally in the source and invented citation indices are rejected; the existing
schema checks still fail closed. Enable with `PROVIDER_MODE=live`, `OPENAI_API_KEY` (server secret only) and `OPENAI_MODEL` (owner's choice, no default).
Tested with a fake transport only (`tests/unit/openai-provider.test.ts`, 7 tests). No real call has been made, no key exists yet, so there is no
accuracy claim and EG-15 and the M6 live evaluation are still unmet. Use synthetic data only until a processing policy exists. Firebase project
`evidencegap-pilot-7k2` (alias `pilot` in `.firebaserc`) exists; billing (Blaze), secrets and deployment are not done.

Update: an owner-supplied key (kept only in the git-ignored `apps/functions/.env.local`, with `PROVIDER_MODE=live`, `OPENAI_MODEL=gpt-5.5`) was used.
`scripts/live-smoke.mjs` extracted claims and split a conclusion correctly on synthetic text, ignored an injected instruction, and gave no scope to
"free and fair". The 28-report demo scenario was then loaded through the live provider (coverage 28 of 40, same as mock). `temperature` is not sent
(reasoning models reject it). This is a handful of spot checks, NOT the M6 live evaluation: no accuracy numbers, EG-15 still unmet. The key was pasted
in chat, so it should be rotated and replaced.

## UI redesign (2026-11-12)
Tailwind CSS 4.3.5 (`@tailwindcss/vite`) with design tokens in `apps/web/src/styles.css`, lucide icons, self-hosted Instrument Sans (UI) and Source Serif 4 (source excerpts, set like documents). New shell (sidebar with icons, status strip), sign-in page, status chips, skeleton and empty states, assessment verdict chips, card lists, responsive forms, and a coverage slot field (one tile per expected slot, gaps hatched and labelled unknown). Motion: view fade, meter fill and tile reveal on Coverage only; all disabled by reduced-motion.
Checked: typecheck, lint, 264 unit tests (contrast test extended to the new tokens), build, and `npm run e2e` 5 of 5 (axe at 390 and 1440 px on the tested screens). One earlier e2e run failed once on a slow assessment step and passed on rerun (timing, not investigated). Fixed along the way: a stale session left the app on "Loading project…" forever; it now signs out only for a dead session.
Not done: no human visual or screen-reader review; Related reports, Tasks, Audit, Members, Deletions and Plan screens were restyled through shared styles and looked at by screenshot but are not all covered by axe.

## Hackathon alignment (2026-11-24)
The project is on Track 5 of the #AI4Elections Hackathon (submission due 13 Dec 2026). `docs/HACKATHON_TRACK5.md` maps the build to the brief, lists red-line gaps (names of individuals in exports, reporter email accounts, `SIM-#####` codes not read by the mock grammar) and the plan. Draft submission documents are in `submission/` (unsigned). Not done: public repo and licence, organiser data import, demo video, problem statement.

Update 2026-11-24: organiser `incident_reports_synthetic.csv` and `polling_units_synthetic.csv` copied to `fixtures/hackathon/` (CC BY 4.0). Mock grammar now reads five-digit codes (265 unit tests pass, lint and typecheck clean). `scripts/load-hackathon.mjs` and `scripts/hackathon-measure.mjs` added. First live-model run on 40 incident reports: 114 claims, 0 wrong location codes, 0 fabricated times, 2 reports with no claim; details and caveats in `docs/HACKATHON_DATA_RUN.md`. No triage (category/severity) scoring yet, so 5B is not measured.

## Roadmap update (2026-11-24)
`ROADMAP.md` now has phases H1 (data and triage), H2 (Nigerian languages), H3 (plain-language UX and components), H4 (AI integration the owner supplies) and H5 (submission), with dates against the 13 Dec deadline, owner inputs and a cut order. Backlog tickets B23-B40 added. Nothing in H1-H5 is implemented yet except the first data run. Next exact task: H1 triage (B25) with held-out scoring, then the names guard (B26).

## H1 data and triage (2026-11-24)
Built: AI triage suggestion (category and severity 0-4) per report as a queued job with strict output validation; a person confirms, changes (reason required) or rejects; decisions are append-only revisions; summary counts only person-decided items and hides counts under 5. Names-and-contact-details warning (heuristic: titled names, "named X", Nigerian phone numbers, emails) shown on triage items and an export gate that needs an explicit acknowledgement. Plan cap raised from 400 to 2000 with chunked slot writes (900 organiser polling units load). Triage suggestions are purged with their evidence. New Triage screen for analysts and reviewers. Organiser data loader and measuring scripts; `npm run eval-triage`.
Files: `services/triage.ts`, `http/m9Handlers.ts`, `providers/*` (triageIncident), `packages/domain/src/personal.ts`, `apps/web/src/panels8.tsx`, `scripts/eval-triage.mjs`, `docs/TRIAGE_EVAL.md`.
Verified 2026-11-24: typecheck, lint, 274 unit tests (new: `tests/unit/h1-triage.test.ts`), eval gates, build, 27 integration tests, `npm run e2e` 5 of 5 including a Triage step with axe on the new screen.
Held-out triage results (127 reports, synthetic labels): category 100% for both the mock and gpt-5.5 (the data uses one sentence per category, so this is an easy test); severity exact 59.8% mock vs 33.9% gpt-5.5; the model found 29.6% of the severity 3-4 reports. Details and what they do and do not mean in `docs/TRIAGE_EVAL.md`.
Corrections: the loader used for the first organiser-data run put the filed category into the report text (a label leak); fixed in the loader and noted in `docs/HACKATHON_DATA_RUN.md`. That part of the run needs repeating.
Limits: the names heuristic misses names without titles and flags some innocent text; severity is a suggestion only and the interface does not sort by it; aggregation by area (polling-unit metadata) is not built, only category-by-severity; no multilingual input tested.
Next exact task: H3 plain-language components and first-run guide on the main screens, then H2 languages.

## H3 plain-language UX and components (2026-11-24)
Built: a plain-language glossary of 18 terms (`apps/web/src/glossary.ts`); a "?" help tip (`InfoTip`, `Term`) next to key words on Coverage, Triage, Conclusions and the report form; shared Callout, EmptyState and first-run guide components (`components.tsx`) with role-specific steps; a Help page (`#/help`, linked from the sidebar, not in the project menu) with every term and a larger-text setting; drafts that survive a reload and an offline queue that sends a report once when the connection returns (`drafts.ts`, same Idempotency-Key, text only, removed on send and on sign-out); an offline banner; clearer empty states and form hints.
Bugs found by the new tests and fixed: the Coverage tile grid made the page wider than a phone screen; hovering Sign out gave white text on a light fill (a CSS specificity clash); both are now covered by browser tests.
Cost control: the live provider is now opt-in. `apps/functions/.env.local` is set to `PROVIDER_MODE=mock` and `OPENAI_MODEL=gpt-5.4-mini` (about a fraction of the cost of gpt-5.5; gpt-5.4-nano was tried and dropped a claim, so it is not used). Set `PROVIDER_MODE=live` only when you want real model calls.
Verified 2026-11-24: typecheck, lint, 281 unit tests (new: `tests/unit/h3-plain-language.test.ts`, 7), eval gates, build, 27 integration tests, `npm run e2e` 7 of 7 (new: first-run guide, help tip, offline queue sent once, larger text, sign-out clears drafts; Coverage, Triage and Help pass axe and have no overflow at 390 and 600 px).
Not done and not claimed: no person other than the build agent has read the wording (the glossary has a length check, not a reading-level test with real readers); no screen-reader pass; icon-first low-literacy mode and a hosted/translated glossary are not built (translations are H2); files cannot be queued offline; drafts live in browser storage, which is readable by anyone using the same browser profile until sign-out.
Next exact task: H2 languages (English, Pidgin, Hausa, Yoruba, Igbo) on top of this glossary and these components.

## H2 languages, H4 AI controls, H5 package (2026-11-28)
Built: interface in English, Nigerian Pidgin, Hausa, Yorùbá and Igbo (about 160 strings and 18 glossary terms each, `apps/web/src/i18n/`), a language menu, a visible DRAFT notice with the English wording beside it, a review-status table on the Help page, `lang` set on the page, and a test that every language has every string with matching placeholders. `REVIEW_STATUS` marks all four as draft; a language becomes "reviewed" only with a reviewer name and date recorded there. The reporter can declare the report language; it is stored and passed to the model as a hint (quotes stay in the original). Screens not yet translated: audit, members, deletions, plan, conclusion results, server error messages (they show English).
Provider controls: phone numbers and emails are replaced by placeholders before any text reaches OpenAI and restored in the reply (names are NOT removed); optional per-task models (`OPENAI_MODEL_EXTRACT/SPLIT/ASSESS/TRIAGE`); every call logs token counts and timing only (no text, no key); event types from the model are tidied to the allowed format.
Package: `npm run demo` (one command: stack, seed, scenario), `npm run screenshots` (9 images in `submission/screenshots/`), README rewritten for the submission, `submission/` documents (problem statement, methodology, evidence, system card, safety statement, data sheet, demo script, checklist), `docs/LANGUAGE_EVAL.md`, `apps/functions/.env.example`.
Verified 2026-11-28: typecheck, lint, 294 unit tests (24 files), eval gates 8 of 8, build, 27 integration tests, `npm run e2e` 8 of 8 (new: language switching in all four languages with axe checks, persisted across reload).
Findings: 20-sentence multilingual smoke test on `gpt-5.4-mini`: place code 20/20, event type 19/20, no invented time, but results varied between two runs and the sentences are AI-written and unchecked. Triage severity remains weak (see `docs/TRIAGE_EVAL.md`); the triage table was not re-run on the cheaper default model.
Mistakes caught and fixed during this work: a hover rule that made Sign out unreadable; the Coverage grid overflowing phones; a loader that leaked gold labels (documented); a strict event-type format that rejected one model output.
Not done and needs people: native-speaker review (Pidgin, Hausa, Yorùbá, Igbo), real-user testing, a screen-reader pass, security review, repository creation and licence, the demo recording, signing the safety statement, rotating the pasted OpenAI key, deployment.
Next exact task: owner actions in `submission/SUBMISSION_CHECKLIST.md`; then re-run `npm run verify-setup` on the final tree.

Final verification 2026-11-28: `npm run verify-setup` first FAILED at `npm ci` (5 s): the lockfile was out of sync because npm on Windows had written an incomplete entry for Tailwind's optional WebAssembly packages. A real Linux CI run would have failed the same way. Fixed by regenerating `package-lock.json` (25 transitive versions moved, for example esbuild 0.25 to 0.28; the regenerated tree was then fully re-tested). The rerun passed every step in a clean copy: `npm ci` 310 s, typecheck, lint, 294 unit tests, build, eval gates, 27 integration tests, and 8 browser tests (`docs/CLEAN_SETUP_REPORT.md`). That is a copy of the working tree, not a git clone, on one Windows machine.

## Redesign milestone (2026-11-28)
Added R1-R7 to `ROADMAP.md` and `docs/DESIGN_BRIEF_R1.md` (design plan reviewed against the brief). Organisers' channels: Azure is the provisioned cloud and a deployed demo is expected; official technical guidelines are not yet published. Nothing in R1-R7 is built yet.
Update 2026-11-28: the organisers' participant rules were read (kept outside the project, not redistributed). Gaps they expose: written roles and a complaints path (rule 7.6), a data-protection statement, real-user testing. Added milestone R8.
R1 first slice built (2026-11-28): new "tally room" palette (ink `#0B1620`, tally blue `#2F43D9`, no party colours) with all contrast tests passing (26), tighter type rhythm with balanced headings and tabular figures, layered card edges, and a two-column work area on wide screens (Evidence: list and form on the left, report detail sticky on the right). Verified: typecheck, contrast tests, `npm run e2e` 8 of 8 (axe at 390 and 1440 px). NOT yet done in R1: page headers with the key number on every screen, a refreshed component set, the mobile bottom bar. Screenshots in `submission/screenshots/` still show the previous look and must be re-captured (`npm run screenshots`) after R3. R2 (motion and Lottie), R3 (layout of every screen), R4 (state tile map), R5 (remaining translations), R6 (deployed demo, Azure decision), R7 and R8 (responsible-AI compliance pack) are not started.
R2 and part of R3 built (2026-11-28): four hand-authored Lottie animations (`apps/web/src/lottie/`: confirm check, loading ring, empty-state sheet, offline signal) played by a small component (`Lottie.tsx`) that loads the player on demand as its own chunk (169 KB, 47 KB gzipped), hides itself from screen readers, and shows only the final frame under "reduce motion"; a saved-decision toast with the check animation (triage and claim decisions; the words carry the meaning, translated in all five languages as drafts); the animated empty state, loading state and offline banner; an animated tally-field illustration on the sign-in page; refreshed screenshots in `submission/screenshots/`. `lottie-web` 5.12.2 added; `npm ci --dry-run` accepts the lockfile.
Verified: typecheck, lint, 294 unit tests, build, `npm run e2e` 8 of 8 (new assertion that the toast announces the saved decision and its animation renders), plus a manual look at each animation. Main bundle is now 569 KB (169 KB gzipped), up from 488 KB, mostly from the language files and design changes.
Not done: R3 (full layout redesign of Conclusions, Related reports, Tasks, Audit, Members, Deletions), R4 (state tile map), R5 (screens still English only), R6 (deployed demo and Azure decision), R8 (roles and complaints path, data-protection statement). The animations were checked visually in one browser only. `npm run verify-setup` was not re-run after this slice.
R3 built (2026-11-28): every screen now opens with a one-sentence purpose band (icon plus plain wording, `ScreenIntro`) in all five languages (12 new strings each; the four Nigerian languages are drafts); the general safety sentence moved to a strip at the bottom of every page; Conclusions, Verification and Members use a side-by-side "workbench" layout on wide screens (form on the left, list and results on the right; one column on narrower screens); Evidence has its two-column list and detail view; the sign-in page has the animated tally illustration. Screenshots refreshed again.
Verified: typecheck, lint, 295 unit tests, `npm run e2e` 8 of 8 (new assertions: Coverage and Conclusions state their purpose, and the Conclusions form is the narrow left column at 1440 px). The clean-copy rebuild (`npm run verify-setup`) passed every step on the tree just before R3 (`npm ci` 218 s, 295 tests not yet; 294 then); it was NOT re-run after R3.
Not done in R3: Related reports, Audit, Deletions and Plan screens only got the purpose band, not a new layout; Triage has no side-by-side view; phone layouts rely on the existing single column. Still open: R4 (state tile map), R5 (screens still English only), R6 (deployed demo, Azure), R8 (roles and complaints path, data-protection statement).

R8 built (2026-11-28): **Report a problem** (menu footer, all roles): a person files a kind of problem and a message; it goes to the reviewer role; the person sees its state and the written answer; a reviewer takes it and closes it as answered or no-action with a required reason; closed reports never change; 20 open per person; idempotent; audit trail without the words; words about deleted evidence are removed by permanent deletion while the record stays; `complaints` collections are not readable by clients (rules). Screen translated into five languages (31 new strings, four are drafts). Written pack: `docs/ROLES_AND_ESCALATION.md` (names to fill in), `docs/DATA_PROTECTION_STATEMENT.md` (proposed retention, not automatic), `submission/JUDGE_SUMMARY.md`; safety statement, system card and participant rules mapping updated.
Verified: typecheck, lint, 301 unit tests (new: `tests/unit/r8-complaints.test.ts`, 6, including role limits, version checks, reason required, audit has no words, flood cap, purge redaction), `npm run e2e` 9 of 9 (new: a contributor reports a problem, a reviewer takes and closes it with a reason, the contributor sees the answer; axe on the new screen). The clean-copy rebuild was not re-run after R8.
Not done and not claimed: nobody has tested the complaints path with real users; named people and contact details are blank in the roles document; response targets are proposals; no lawyer has reviewed the data-protection statement; there is no notification when a report is answered (the person must open the screen); contributors' problem reports cannot attach a screenshot.
R5 partly built (2026-11-28): the screens an observer on a phone uses are now translated into the four Nigerian languages (drafts): report detail (heading, status line, size and time line, source text, deletion notices), upload error messages, the submit confirmations and offline message, the evidence table headings, and My tasks (status words, assigned-to, resolution, start and submit buttons, empty state). 50 new strings per language; English wording is unchanged so existing tests still read the same text. The completeness test covers every new key (301 unit tests; one allowed exception, the abbreviation "ID").
Still English only: Coverage numbers' explanatory text that comes from the server (denominator label, coverage note), claims review forms, Related reports, Conclusions results, Audit, Members, Deletions, Plan, Export, Eligibility controls, relationship and task cards for analysts and reviewers, and server error messages. Icon-first low-literacy mode is not built. Translations remain AI drafts that no native speaker has checked.
Verification 2026-11-28 (after R3, R8 and R5): the clean-copy rebuild (`npm run verify-setup`) passed every step on the tree as of R8 (`npm ci` 310 s, typecheck, lint, 301 unit tests, build, eval gates, 27 integration tests, 9 browser tests; `docs/CLEAN_SETUP_REPORT.md`). R5 was added after that run; on the working tree the checks pass individually (typecheck, lint, 301 unit tests, `npm run e2e` 10 of 10, including a new test that an observer sees the report form, list and My tasks in Yorùbá with the draft notice and no accessibility problems). The clean-copy rebuild has NOT been re-run since R5.
R4 built (2026-11-28): **Coverage by state**, a tile map of the 36 states and the FCT. One equal tile per state (positions in `packages/contracts/src/states.ts`), so no size or importance is implied; the layout is a cartogram, not a geographic map. Plan rows (CSV or JSON) may carry an optional `state` column (spellings such as "akwa-ibom", "FCT" or "Abuja" are normalised; anything else is refused with a row-level error); a state never changes a slot's key. The coverage answer now includes `byState` (37 rows), `byStateUnassigned` and `byStateMinGroup`. A state with fewer than 5 expected slots shows no numbers (a masked tile), and when exactly one state would be hidden while every slot has a state, the smallest shown state is hidden too so the hidden figures cannot be found by subtraction. Each tile is a list item with a full sentence for screen readers (for example "Kano: 5 of 5 expected reports confirmed"); the same figures are in a table behind "Show the same figures as a table". Translated into the four Nigerian languages (17 strings, drafts). The demo loader spreads the 40 fictional units over eight states (an assignment made in the script, not data); the organiser-data loader uses each polling unit's own state.
Bugs found and fixed while building it: the web app could not import the domain package (it needs Node's crypto), so the state list moved to the browser-safe contracts package; the class name `hidden` collides with Tailwind's built-in `hidden` (display: none), which would have made masked tiles vanish, so it is now `masked`, with a browser test that serves a coverage answer containing a small state and checks the tile is on screen with no numbers; queued offline reports are now retried every 6 seconds while the person is online (before, one failed first attempt left a report waiting until a reload).
Verified: typecheck, lint, 309 unit tests (new: `tests/unit/r4-state-map.test.ts`, 8), `npm run e2e` 11 of 11 (new: map assertions on Coverage with axe, and the masked-tile test). Two e2e runs in this stretch failed once each on a polling-timing step (offline queue send; Triage confirm count) and passed on rerun; both waits were lengthened, and the cause of the Triage one was not proven. The clean-copy rebuild was NOT re-run after R4.
Not done: the map shows confirmed counts only for plans that have a state column (the plan editor in the app has no state input beyond the CSV text); no per-state drill-down; tiles are not clickable; the map has not been seen by a real user; tile colours are checked by axe in the tested states only.
Clean-copy rebuild failure, recorded honestly (2026-12-01): the run started after R4 failed at `npm run e2e` with two contributor tests timing out at 30 s (a "Network error" message that did not appear, and the offline queue not emptying). The same run showed the integration step taking about twice as long as usual and the clock jumped three days, so the machine was probably stalled or asleep. I reran `npm run e2e` in the same kept clean copy and all 11 browser tests passed. I did not prove the cause. The full rebuild is re-run after R6 below.
R6 prepared, NOT deployed (2026-12-01): (1) Azure OpenAI option behind the same AI interface (`AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_API_KEY`, optional `AZURE_OPENAI_API_VERSION`): the key goes in an `api-key` header and only to an https `*.openai.azure.com` or `*.cognitiveservices.azure.com` address, anything else is refused before a request is made; an incomplete Azure setup falls back to OpenAI, never to a half-configured call; unit-tested with a fake server (`tests/unit/r6-azure.test.ts`, 4 tests), never run against a real Azure resource. (2) `submission/ARCHITECTURE.md` and `submission/architecture.svg` name every service and its role and state which Azure options are built, tested or only described. (3) `npm run predeploy` (read-only): checks the target is a real project, the web build is not pointed at the emulators, no key in what would be uploaded, local env files are not uploaded, AI mode is mock unless `--allow-live`, synthetic mode is on, Firestore and Storage rules refuse client writes, and demo seeding is guarded; verified to pass with correct settings and to fail on a planted key and on live mode without the flag. (4) `scripts/seed-demo.mjs --hosted --project <id>` for a real synthetic demo project, refusing without `CONFIRM_SYNTHETIC_DEMO=yes`, a chosen password of 12+ characters (not the emulator password), a non-demo project id and an emulator-free environment; all six refusals were run; the successful hosted path was NOT run. (5) `firebase.json`: functions upload ignores `.env.local`; a report-only content security policy header. (6) `docs/DEPLOY_RUNBOOK.md` with what the owner must decide and the exact steps.
Not done and not claimed: no deployment, no billing, no real Azure resource used, no CSP enforcement, region and cold-start behaviour unknown. Needs the owner: the go-ahead, linking billing and a budget alert in the Firebase console, a demo password, and the organisers' official Azure guidelines.
Read-aloud (2026-12-01): a **Listen** button next to each screen's purpose sentence, the welcome guide, help tips, Help glossary entries and a report's text (`Listen.tsx`, `speechCore.ts`). It uses only voices that run on the device (network voices are never chosen, so nothing read is sent anywhere); Pidgin is read with a Nigerian English voice and labelled "approximate"; if a language has no suitable local voice there is no button, and Help shows a per-language table of what the device has. 12 new strings per language (drafts for the four Nigerian languages). Tested with a stubbed speech engine: unit tests for the voice rules (`tests/unit/tts-voices.test.ts`, 6) and a browser test (native Hausa voice used, Pidgin approximate, a network Yorùbá voice ignored, Help table truthful, axe clean). A speech engine that throws is caught and stays silent.
Not done and not claimed: never tried on a real phone or a real Hausa, Yorùbá or Igbo voice (many devices will have none, so people may see approximate or no read-aloud); no recorded or cloud voices; no service chosen. `docs/SPEECH_OPTIONS.md` records what a web search found about Spitch, Azure AI Speech (Hausa, Yorùbá and Igbo voices NOT confirmed), Meta MMS (non-commercial licence) and others, and the decisions that are the team's: never send report text to a cloud voice, only voice strings a native speaker has approved, choose a service and accept its terms.
Verified: typecheck, lint, 319 unit tests, `npm run e2e` 12 of 12. The clean-copy rebuild passed every step just before this feature (`npm ci` 382 s, 313 tests, 11 browser tests) and was not re-run after it.

Azure AI Speech (2026-12-01): checked Microsoft's official language-support page: the only Nigerian text-to-speech voices are English (Nigeria) `en-NG-EzinneNeural` and `en-NG-AbeoNeural`; Hausa, Igbo and Yorùbá are speech-to-text only. Built the recorded-clip pipeline for fixed interface sentences (`apps/web/src/audioPlan.ts`, `audioManifest.ts`, `scripts/generate-speech.mjs`, `fixtures/speech/approved.json`): dry run by default, only sentences a named reviewer approved for that exact text, English and Pidgin only, key sent only to the regional speech host, build time only. Listen plays a clip when the manifest has one, else the device voice. See `docs/SPEECH_OPTIONS.md`.
Verified: typecheck, lint, 9 new unit tests (`tests/unit/tts-azure-audio.test.ts`), dry run printed 0 approvals and sent nothing. 328 unit tests (29 files) pass; `npm run e2e` 13 of 13 (new: a device with no voice plays a recorded clip only for the one sentence in a routed manifest). The clean-copy rebuild was NOT re-run after read-aloud and the audio pipeline.
Not done and not claimed: never run against real Azure; no clip recorded or listened to (no approved sentence, no key); Hausa, Yorùbá, Igbo have no Azure voice; no speech-to-text built (privacy decision needed). Next exact task: owner supplies reviewer approvals and an Azure Speech key/region, then `npm run speech-audio -- --write`.
Clean-copy rebuild (2026-12-01, after read-aloud and the audio pipeline): `npm run verify-setup` passed every step with exit 0 (328 unit tests, 1 + 8 + 27 further tests in the other projects, 13 browser tests). This supersedes the earlier note that it had not been re-run.

Hosted demo (2026-12-13): deployed to https://evidencegap-pilot-7k2.web.app on the owner's go-ahead (Blaze plan). Firestore rules and indexes, Storage rules, both functions (`api`, `dispatchJob`, us-central1) and Hosting are live. Live AI is on: `PROVIDER_MODE=live` with `gpt-5.4-mini`, the OpenAI key held in Secret Manager (set by the owner, never in a file). Fixes needed on the way: the functions package listed the internal workspace packages, which Cloud Build tried to fetch from npm (removed; they are bundled); the half-created API service lacked public invocation (now `invoker: "public"`; every route still checks token, role and scope); container-image cleanup policy set to one day. Verified: health check shows `providerMode: live, synthetic: true`; an unsigned API call gets 401. Not verified: any signed-in flow on the live site (demo accounts not yet created: the seed needs Google application-default credentials for the project owner's account), and no live-AI call has run on the hosted site yet. No Azure: the team got no Azure credits.
Code pushed to a private GitHub repository (Emmanuels-Hub/evidencegap); making it public is the owner's decision.
Demo video: `scripts/record-demo.mjs` records a silent walkthrough of the local demo (sign-in, coverage and state map, a report, triage confirm, three conclusion checks, Pidgin and Hausa, Report a problem, Help) to `submission/video/evidencegap-walkthrough.webm` (71 s, 1280x800; kept out of git).
Hosted demo, later the same day: switched the live model to `gpt-5.4-nano` for cost (owner's $1 OpenAI budget); untested in our evaluations. Demo accounts reviewer/admin/contributor@demo.test created with a generated password kept in the git-ignored `.env.demo`; the owner's own account was given the admin role (`scripts/grant-member.mjs`). `scripts/load-scenario.mjs` gained a guarded `--hosted` mode (admin-minted custom tokens, no passwords), but it needs the Service Account Token Creator role, which the owner declined, so **no data is loaded on the live site**. The temporary grant made earlier was removed; the service account has no extra bindings. For manual loading: `submission/manual-load/plan.csv` (validated by the plan preview endpoint locally: 40 rows, valid) and `submission/manual-load/reports.md` (28 synthetic reports).

Hosted demo switched to the mock AI (2026-12-13, owner's decision to avoid AI cost): `PROVIDER_MODE=mock` in the hosted functions env, functions redeployed; health reports `providerMode: mock`. Demo data is loaded by the owner with `scripts/load-hosted.ps1`.

Public repository (2026-12-13): https://github.com/Emmanuels-Hub/evidencegap-ai4elections, one clean commit with no confidential material. The earlier private repository stays private as a working copy.

Azure (2026-12-15): web front end deployed by the owner through the Azure portal to App Service in `rg-ai4elections-team-EvidenceGap`; it serves the build and proxies `/api/*` to Firebase. Azure CLI creation was blocked by the organisers' MFA policy for guest accounts, so the owner created it in the portal. Checked: home 200, health ok via Azure, unsigned API 401, sign-in page renders with no console errors. Not checked by Claude: signed-in screens on the Azure address.
