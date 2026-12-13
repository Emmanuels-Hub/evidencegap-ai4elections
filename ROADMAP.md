# Roadmap — milestone-gated build
Planning estimate: 18–25 focused engineering days for the core, dependent on team availability and AI
provider access. This is an effort estimate, not an organiser schedule or delivery guarantee. Parallel
human work is possible; dependencies and quality gates remain. Emmanuel owns application/AI integration;
Daniel owns architecture/data-flow review; both review acceptance evidence.

| Milestone | Estimate | Dependencies | Deliverable | Exit gate |
|---|---|---|---|---|
| M0 Foundations | 2 days | none | Repo, locked dependencies, local services, auth, CI, contracts | Fresh setup and role-isolation smoke test |
| M1 Evidence vertical slice | 3 days | M0 | Upload, private storage, parsing, jobs, source view, audit | EG-01/03/14; retry and bad-upload tests |
| M2 Claims and coverage | 3 days | M1 | Plan import, confirmed claims, slot mapping, gap dashboard | EG-02/04/07; exact 28/40 and N/A fixtures |
| M3 Relationships and tasks | 3 days | M2 | Duplicate/contradiction suggestions, review, verification queue | EG-05/06/09; time-scope negatives pass |
| M4 Conclusion checker | 4 days | M3 | Scoped retrieval, live adapter, citations, labels and human review | EG-08/10/15; critical unsupported claims blocked |
| M5 Interface and exports | 2–3 days | M4 | Accessible responsive flows, reviewed export, stale handling | EG-11/13; keyboard and revoked-source tests |
| M6 Evaluation and demo | 1–3 days | M5 | Expanded fixtures, model report, demo script, clean setup | EG-12; critical suites pass, limitations disclosed |
| M7 Pilot hardening | 1–2 weeks | M6 | Restore drill, privacy/retention, load tests, real user feedback | Owner approves pilot readiness evidence |
| M8 Optional expansion | separate estimate | M7 | Anchoring, audio, multilingual evaluation | Independent tests and approved scope/budget |

## If time is short
Preserve text intake, coverage, conclusion checking, citations, permissions, human review and tests.
Defer image OCR polish, complex graph views, audio, multilingual support and blockchain. Keep original
files and explicit unsupported-format messages. Do not replace genuine analysis with canned demo output.

## Completion workflow
At each milestone run relevant checks, write evidence into STATUS.md and identify blockers. Continue to
next milestone when gate passes; do not repeatedly ask permission for already authorised local work.
If a prerequisite is missing, work on independent tasks and record the specific dependency.

---

# Hackathon track and inclusion phases (added 2026-11-24)

Progress (2026-11-28): **H1, H2, H3, H4 and H5 are built and verified locally** (see STATUS.md). Remaining items need people, not code: native-speaker review of the four translations (moves them from draft to reviewed), real-user testing, repository and licence, demo recording, deployment.

Context: the project competes on Track 5 (Election Observation and Citizen Accountability) of the #AI4Elections Hackathon.
**Submission due 13 Dec 2026** (the organisers' deadline; Demo Day 15-16 Dec). That is the only date constraint. The phases below have no
time windows of their own: they run as fast as the work and review allow, in dependency order. Gap analysis: `docs/HACKATHON_TRACK5.md`. First run on organiser data:
`docs/HACKATHON_DATA_RUN.md`. They sit beside M7 (pilot hardening),
which stays parked until the owner decides on region, retention, partner and data.

M0-M6 are done locally. M7's locally doable part is done. Everything below is new.

| Phase | Pace | Depends on | Deliverable | Exit gate |
|---|---|---|---|---|
| H1 Data and triage | as fast as possible | organiser data (downloaded) | Full import of the 900 polling units (plan cap and batching), incident intake, **AI-suggested category and severity that a person confirms**, privacy-safe aggregation (minimum group sizes), guard that warns when a report names individuals | Triage scored on a held-out split of `incident_reports_synthetic.csv`: per-category precision and recall, severity agreement, alerts per 1,000 records; report committed |
| H2 Languages | as fast as possible | owner supplies native-speaker reviewers | UI and guidance in English, Nigerian Pidgin, Hausa, Yoruba and Igbo; report-language field; locale-aware dates and numbers; right wording for missing, unknown and not-supported states | Every UI string present in all five languages with a review status; a language is only shown as "reviewed" after a native speaker signs it off; per-language extraction results with n disclosed |
| H3 Plain-language UX and components | as fast as possible | existing Tailwind shell | Shared component set (button, field, card, chip, empty state, step guide, info tip, glossary), icon on every action and status, first-run guide, "what does this mean?" help on every technical term, icon-first low-literacy mode, large text, drafts kept offline and sent when back online | Owner review of the main flows by someone who is not an engineer (can they file a report unaided, what confused them), plus feedback fixes; axe clean on every screen at 390 and 1440 px; keyboard and screen-reader pass |
| H4 AI integration (owner adds) | as fast as possible | owner's keys, model choice, processing policy | Provider settings and model choice per task, keys only as server secrets, cost and latency metering, text redaction before anything leaves the server, side-by-side comparison of providers on the same cases | Live eval on the held-out set for each provider; failure cases and cost recorded; synthetic data only until a policy exists |
| H5 Submission package | as fast as possible | H1-H4 | Public repo from the template, licence chosen by the team, one-page problem statement, methodology, evidence, final model card, safety statement, data sheet, 3-minute demo video, README that runs on a clean machine, hosted demo if the owner approves billing | Organiser checklist ticked line by line; rehearsal on a clean machine; AI-assistance disclosure included |

## What "inclusion" means here (so it is testable)
- Same function in every language: nothing is removed or simplified in a way that changes meaning.
- Translations are drafts until a native speaker reviews them. AI-drafted text is labelled draft in the interface and the repo.
- Each language gets its own measured results for extraction and triage; a language with too few test cases says so instead of showing a number.
- Plain wording: short sentences, one idea each, the same word for the same thing throughout, and an example next to anything technical.
- Icons and colour support the words and never replace them.
- Works on weak connections: drafts survive going offline; nothing is lost on a failed send.

## Owner inputs (none block the build; each improves a gate)
| Needed | For |
|---|---|
| Native-speaker reviewers per language (Pidgin, Hausa, Yoruba, Igbo) | Moves a language from "draft" to "reviewed"; the build ships all five as drafts without them |
| Which AI providers and models, and who holds the keys | H4 (gpt-5.5 is wired today) |
| Rotate the OpenAI key that was pasted in chat | Security hygiene |
| Team size (2-4), licence, public repo name, hosted-demo billing decision | H5 |

## Order if time runs short
Keep: H1 triage with honest scoring, the safety guard, H3 plain language on the three main screens (submit, review, coverage), H5 package.
Cut first: complete Hausa/Yoruba/Igbo coverage (ship Pidgin plus English fully, others partially, and say which), offline queue, side-by-side provider comparison.
Never cut: human confirmation of AI suggestions, the limitations statement, the native-speaker review label.

---

# R-series: premium redesign and scoring alignment (added 2026-11-28)

Why: the organisers publish these weights (general rules): technical functionality and innovation **25%**, electoral relevance and usefulness **20%**, cybersecurity, privacy and responsible AI **20%**, inclusion and multilingual **15%**, scalability and feasibility **15%**, demonstration and documentation **5%**. Judges come from several backgrounds, not only engineering, so the interface and documents must make sense to non-engineers. Design plan: `docs/DESIGN_BRIEF_R1.md`. Deadline is still 13 Dec 2026; the series has no time windows of its own. **Progress 2026-11-28:** R1 first slice done (palette, type rhythm, two-column Evidence); R2 done (four Lottie animations, toast, empty, loading and offline states, sign-in tally illustration); R8 done (in-app problem reports answered by the reviewer role, roles and escalation, data-protection statement, judge summary); R3 done for the main screens (purpose bands everywhere, side-by-side layouts for Conclusions, Verification, Members and Evidence; Related reports, Audit, Deletions and Plan only got the band); R5 partly done (observer-facing screens translated; analyst and admin screens still English); R4 done (state tile map with small-count hiding, accessible list and table); R6 prepared but not deployed (Azure OpenAI option, architecture document, pre-deploy check, hosted seeding guard, runbook); R7 not started.

Organisers' guidance (2026-11-28): Azure is the cloud being provisioned; teams should be ready to demonstrate a deployed solution and document the cloud services used; each team uses its own repository.

| Milestone | Deliverable | Rubric line it serves | Exit gate |
|---|---|---|---|
| R1 Design system and shell | New tokens, a narrow rail (bottom tab bar on phones), page headers with the one key number, two-column work area on desktop, cards only for real objects, refreshed components | Demonstration and documentation 5%, inclusion 15% | Screens match `docs/DESIGN_BRIEF_R1.md`; contrast tests, axe at 390 and 1440 px, keyboard pass; existing 8 browser tests still pass |
| R2 Motion and Lottie | Tally field fills in once, confirm check, skeleton loading, page fade, four Lottie illustrations (confirm, loading, empty, offline), all loaded on demand and off under reduced motion | Functionality and innovation 25%, demonstration 5% | Animations never carry meaning alone; no layout shift; bundle growth measured and recorded |
| R3 Layout redesign of every screen | Coverage, Evidence (list plus detail side by side), Triage, Conclusions (claims as separate objects with sources beside them), Related reports, Tasks, Audit, Members, Deletions, Help, Sign-in | Electoral relevance 20%, functionality 25% | Each screen has loading, empty, error, stale and permission states; screenshots refreshed |
| R4 Nigeria state tile map | A cartogram of 36 states plus FCT showing coverage per state, equal tiles, small-number suppression, keyboard and screen-reader table alternative; needs a state field on plan slots (organiser polling-unit data has one) | Electoral relevance 20%, privacy 20% | Map and table agree; no state under the minimum group size is shown; no precise location anywhere |
| R5 Inclusion pass | Translate the screens still in English (audit, members, deletions, plan, conclusion results, server errors), icon-first low-literacy mode, language-aware date and number formats, reading-level check of all English copy | Inclusion and multilingual 15% | Every string in all five languages (still marked draft until native review); per-language screenshots |
| R6 Deployed demo and architecture | A hosted demo and an architecture document naming each service and what it does. Azure options: Azure OpenAI as a provider behind the existing interface (small change), Azure Static Web Apps or Container Apps for the web app and API. Decision waits for the official technical guidelines | Scalability and feasibility 15%, functionality 25%, demonstration 5% | A person outside the team opens the URL and completes the main flow; cost alert set; keys only as server secrets |
| R8 Responsible-AI compliance pack | Written roles and escalation page; an in-app way to report an error or complaint about a result, routed to a named human role; data-protection and retention statement (NDPA 2023); complaints and harm handling added to the safety statement; a one-page judge summary for non-engineers | Cybersecurity, privacy and responsible AI 20% (also the participant rules's mandatory rule 7.6); targets the Responsible AI and Safety special award | A complaint can be filed, assigned and closed with a recorded reason; documents reviewed by someone outside the team |
| R7 Submission rehearsal | Re-record screenshots and the 3-minute video from the new design; update evidence documents; clean-copy rebuild | Demonstration and documentation 5% | Checklist ticked; `npm run verify-setup` passes |

## What needs the team (not code)
- Confirm the eligibility points in the organisers' participant documents.
- Fill the pinned finalist form so Azure credits can be allocated (every member).
- Read the official technical and submission guidelines when published.
- Decide Azure usage once the guidelines say what is required; create the team repository.
- Native-speaker review of the translations; a short usability session with a few real users.

## R9 Native voices (added 2026-12-01)
| Milestone | Deliverable | Rubric line | Exit gate |
|---|---|---|---|
| R9a Device read-aloud | Listen button using local device voices only; approximate label for Pidgin; Help table of what the device has | Inclusion, accessibility and multilingual 15% (and the Electoral and Civic Inclusion award) | **Done and tested with a stubbed engine**; not tried on real devices |
| R9b Recorded voices for fixed sentences | Pre-generated audio for interface sentences that a native speaker has approved, from a service the team chooses; fallback to the device voice | Same | **Built for English and Pidgin only (Azure en-NG voice), gated and tested with a fake server; nothing recorded** (no approved sentence, no key). Azure has no Hausa, Yorùbá or Igbo voice. Never for report text |
| R9c Listener testing | Try on the phones observers use, with low-literacy listeners | Same | Not started |
