# Architecture decisions and open questions
| ID | Decision | Reason / consequence |
|---|---|---|
| ADR-01 | Web-first responsive app | Reviewer workspace is document-heavy; native app deferred |
| ADR-02 | ~~Flask/PostgreSQL~~ superseded by ADR-10 | Original baseline; replaced 2026-11-12 |
| ADR-03 | Firebase Auth, Firestore authorisation | Firebase Auth identity with explicit org/project membership documents and custom claims only as a hint |
| ADR-04 | AI adapter, mock plus one live provider | Reproducible tests and no provider lock-in |
| ADR-05 | Source-linked explanations, no truth score | Prevent numerical confidence being mistaken for verified facts |
| ADR-06 | Frozen snapshots and append-only decisions | Reproducibility and explicit stale state |
| ADR-07 | Private projects and synthetic demo | No unauthorised collection or public allegations |
| ADR-08 | Blockchain optional after core | Integrity alone cannot solve evidence interpretation |
| ADR-09 | Project-local Claude skills | User requested Claude build workflow; no account-wide installation |
| ADR-10 | All-TypeScript Firebase stack (supersedes ADR-02) | See below |
| ADR-16 | Permanent deletion, deletion ledger, membership management, visibility-aware polling | See below |
| ADR-11 | Bounded upload through the API function; no signed URLs or multipart in M1 | Storage emulator cannot sign URLs and files are capped at 5 MB; revisit for large files. Raw body plus `X-Source-*` headers replace multipart |

## ADR-10 (2026-11-12) TypeScript monorepo on Firebase
**Context.** Owner wants one language (React/TypeScript), Firebase as the database, and accepts the paid
Blaze plan. A browser-only app cannot keep provider keys private, run parsing/AI jobs or enforce
cross-document invariants.
**Alternatives.** Keep Flask+PostgreSQL; Next.js+PostgreSQL; client-only Firestore (rejected: breaks
server-side scope, key custody and worker rules).
**Decision.** React + TypeScript + Vite web app; Cloud Functions for Firebase (2nd gen, Node/TypeScript)
as the only writer; Firestore for data; Cloud Storage for private blobs; Firebase Auth; Cloud Tasks / Firestore-
triggered functions for jobs; Firebase Emulator Suite locally. npm workspaces monorepo with shared
`packages/contracts` (zod schemas + types) and `packages/domain` (pure, tested domain logic).
**Consequences.**
- Firestore has no joins or foreign keys. Referential and scope integrity move into domain services using
  transactions, project-scoped document paths (`orgs/{o}/projects/{p}/...`) and verification of parent IDs on
  every write. Security rules deny all client writes and allow reads only for active members (defence in depth;
  Functions remain the enforcement point).
- Retrieval is scoped Firestore queries plus in-function filtering; full-text search is deferred to a
  separate decision (no embeddings or external search before baseline evaluation).
- Audit hash chain uses a per-project counter document updated in the same transaction as the mutation.
- Firestore transactions are limited (500 writes, 10 MiB); bulk operations (deletion cascade, invalidation)
  run as resumable, idempotent jobs with explicit progress state.
- Source span offsets are Unicode code-point indices (start inclusive, end exclusive) computed by a shared
  TypeScript helper; never use raw UTF-16 string indexes.
- Requires Blaze billing: owner must set budget alerts before any hosted deployment.
**Affected.** ARCHITECTURE, DATA_MODEL, DEPLOYMENT, STATE_MACHINES (outbox), BACKLOG B05, CLAUDE.md, README.
**Migration.** None; no application code existed. **Owner.** Emmanuel / Daniel.

Open before pilot: processing region/provider, retention, reviewer partner, approved datasets, real event
taxonomy and consent model. Before multilingual expansion: evaluated languages and qualified reviewers.
Before public claims: evidence of utility and competitor comparison; no assertion of global uniqueness.

Change template: ID, date, context, alternatives, decision, affected contracts/tests, migration and owner.

## ADR-12 (2026-11-12) M2 data decisions
**Context.** Firestore has no joins; coverage must stay deterministic and re-evaluated on every read.
**Decision.**
- No `locations` collection: a location is a `locationCode` (plus label) on each expected slot. Slot identity is a
  hash of (location, event, start, end), so the same slot keeps its key across plan versions.
- No stored `slot_observations`: an observation is an ACCEPTED claim with complete structured fields, evaluated at
  read time. It counts only if its claim belongs to the evidence's current text revision and the evidence is active.
- A claim can be confirmed only with location, event type and event time all present (a reviewer may correct them
  with a reason); otherwise it can be rejected or left proposed. Partial claims therefore never count.
- Plan commits and exclusions rewrite all slots in one transaction, so a plan is capped at 400 slots
  (Firestore's 500-write limit); larger plans need a resumable batch design.
- Plan `cutoff` filtering from the contract is not implemented; only `eventType` filters coverage.
**Consequences.** Coverage reads scan up to 2000 accepted claims plus their evidence documents; revisit before
pilot-scale data. Revisit if location metadata beyond a label is needed.

## ADR-13 (2026-11-12) M3 rules for suggestions and tasks
**Decisions.**
- Contradiction suggestions exist only for one-time events (`opening`, `closing`), between two reviewer-confirmed
  claims from different evidence, same location, both times inside the same expected slot window and more than
  15 minutes apart. Everything else (queue size, crowd, different windows, different locations) is never suggested,
  because without an extracted value a change over time cannot be told from a conflict (AT-05). Times within 15
  minutes are `corroborates`, which states agreement only. Precision is deliberately favoured over recall.
- Duplicate / shared-origin suggestions use word 3-gram overlap (>= 0.9 duplicate, >= 0.6 similar) and are skipped
  when both claims name different locations (templated reports must not look related). The score is a ranking
  signal only; every relationship carries `independence: not_established` and accepting one changes no count.
- Analysis is a deterministic job (no model), deduplicated by deterministic ids, capped at 200 new suggestions per
  run and 500 claims considered. A suggestion becomes `stale` at read time if a cited claim is superseded/rejected
  or its evidence is not active; stale suggestions cannot be decided.
- Tasks are created by analyst+ (the contract said "permitted member"). Assignees must be active members of the
  same project. Contributors act only on tasks assigned to them. Reviewers resolve; analysts and assignees submit a
  resolution for review; cancel, reassign, return and reopen need a reason.
**Consequences.** The thresholds are untuned engineering defaults with no evaluation behind them; EG-06's precision
target (>= 0.90) is unmeasured until M6 labelled data exists.

## ADR-14 (2026-11-12) M4 conclusion checking
**Decisions.**
- Provider interface gained `splitConclusion` and `assessClaim` (plus `model`). Every provider method returns `unknown` and
  is validated against a strict schema; the mock is deterministic and labelled; the live provider is still a stub that
  fails closed because no provider, account or processing policy has been approved.
- The evidence rules outrank the model. Per atomic claim the server computes the scope facts by code (universal and
  existential quantifiers, time rules, stated numbers, unresolved contradictions, missing slots) and the resulting
  label is authoritative; a differing model label is recorded (`aiLabel`, `overridden`) and the model's contradicting
  explanation is replaced by a rule-based one. Claims about winners, fraud, validity or identities are always
  `out_of_scope`. A claim with no checkable scope can only be insufficient or out of scope. A "supported" verdict
  with no model citations is given the rule-selected excerpts and says so.
- Citations are exact code-point slices of revisions in the frozen snapshot; any invalid citation rejects the whole run
  and stores no verdict. A provider failure is a failed job (retried 3 times, then visible with Retry), never a label.
- Scope is explicit (reference date and UTC offset are required; "on time" only works with an explicit `onTimeBy`).
  The mock reads atomic-claim scope with a small documented grammar (all N / PU-a to PU-b / named locations / any;
  "at", "by", "before", "after" times; opening and closing); anything else becomes an unscoped, insufficient claim.
- Snapshots freeze reviewer-confirmed observations on current revisions of active evidence (optionally up to a cutoff),
  the plan version and unresolved contradiction suggestions, with a SHA-256. Freshness is recomputed on every read:
  `invalidated` if a cited revision no longer backs an eligible observation, otherwise `stale` if anything relevant
  changed. Observations are stored as small maps because Firestore rejects nested arrays.
- Reviewer decisions are append-only records; the model output is never edited. accept/revise require `fresh`; reject is
  always allowed; a revised label may be more cautious than the rules but never "supported" beyond them.
**Consequences.** EG-15 (approved live provider with telemetry) is NOT met. Quality of any real model against these
rules is unmeasured until M6. The mock grammar is a stand-in, not a language-understanding claim.

## ADR-15 (2026-11-12) M5 exports and interface
**Decisions.**
- An export is of ONE assessment's current human decision (accept or revise) and only while the assessment is fresh. The
  request pins the decision version; a newer decision, a stale or invalidated assessment, or a withdrawn, excluded or
  revised cited source invalidates the export.
- Validity is checked at request, at the start of the build, again immediately before publishing (a source withdrawn
  during the build ends invalidated, not ready), and on every read and download. Invalidation is therefore effective
  immediately and does not depend on a background job; the stored status is updated lazily and audited once.
- Files are built from the frozen snapshot (coverage is recomputed from the snapshot's observations and plan version, not
  from live data), stored privately with a SHA-256 that is verified on download, and served only to reviewer+ as an
  attachment. Every file states snapshot ID and hash, generation time, validation checks, provider mode (a mock-made
  export says so), data mode (synthetic or live), coverage with its denominator, the reviewer's labels next to the
  system's, cited excerpts, and the standing limitation that downloaded copies cannot be recalled.
- Markdown output escapes all structure characters and HTML in evidence and draft text; the JSON has a versioned schema.
- Interface: hash routes with role-aware navigation (contributors see only their own submissions and tasks), a skip link,
  focus moved to the main region on navigation, labelled landmarks and tables in labelled scroll regions, 44px targets,
  a 3px focus ring, text-plus-symbol labels, reduced-motion support, and design tokens as CSS variables whose contrast is
  checked by a unit test. A Playwright run against the installed Chrome with axe-core covers the main flows.
**Consequences.** Exports cannot be recalled once downloaded and this is stated in every file and in the UI. PDF export,
signed or timestamped exports, and anchoring are not built. The browser tests use the mock provider and synthetic data.

## ADR-16 (2026-11-12) M7 deletion, membership and polling
**Decisions.**
- Permanent deletion is admin-only, needs a reason, the evidence version and a typed confirmation. Request sets `deletion_pending`
  in the same transaction as the deletion record, an outbox job and an audit event, so the evidence is hidden immediately and
  independent of the worker. The purge is idempotent and resumable (chunked), removes the evidence, its revisions, claims and
  their revisions, relationships, upload receipts, checksum guard and original blob, deletes or invalidates dependent exports
  and their files, unlinks tasks, and REDACTS cited quotes in assessments and snapshots (the assessments themselves are kept
  as records, marked invalidated). After three failed attempts the job is `failed` and the evidence stays hidden.
- What remains: a tombstone with ids and timestamps only, a minimal ledger entry (no content), the deletion record and audit
  events. Audit events never contain evidence text.
- Restore: backups predate deletions, so the ledger is exported and kept outside the database; `replayDeletionLedger` re-applies
  it after a restore (`docs/RUNBOOK_RESTORE.md`). Only a logical drill on the emulator has been done.
- Membership is managed by project admins only, by email of an EXISTING Firebase account; revocation keeps the document inactive;
  role changes and revocation use version CAS; the last active admin cannot be removed. No invitations, no email, no org admins.
- Dashboard polling pauses while the tab is hidden and uses longer intervals (10-15 s idle). It is still polling, not push.
**Consequences.** The Firestore rules still let analyst+ read the document of a `deletion_pending` evidence through a client SDK
until the purge finishes (the shipped web app has none). Scans are capped at a few hundred documents per collection per run.
Membership email is stored on the member document (visible to admins only).
