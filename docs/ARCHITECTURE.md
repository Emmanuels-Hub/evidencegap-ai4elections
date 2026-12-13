# Architecture
## Chosen baseline (ADR-10)
All-TypeScript monorepo. React + Vite web app; Cloud Functions for Firebase (2nd gen, TypeScript) as the
only server-side writer; Firestore for data; Cloud Storage for private blobs; Firebase Auth for identity with
organisation/project roles stored in Firestore membership documents; Cloud Tasks and Firestore-triggered
functions for jobs; Firebase Emulator Suite for local development. AI is behind a provider adapter.
Use supported releases pinned during M0. This is an architecture choice, not a dependency-version claim.

## Boundaries
Browser obtains Firebase ID token → callable/HTTPS function verifies token → membership service resolves
roles from Firestore → domain services enforce organisation AND project scope → repositories only address
documents under `orgs/{orgId}/projects/{projectId}/...`.
Functions own all writes. Firestore rules deny every client write and allow reads only to active members of
that organisation/project; rules are defence in depth, not the enforcement point. Browser never receives
provider credentials. Uploads in v1 go through the `api` function as a bounded body (5 MB; no multipart parser): the function checks
membership, size, declared type and magic bytes, stores the object under a private quarantine prefix keyed by
SHA-256, and a queued job validates and parses it. Signed upload URLs for larger files are deferred (ADR-11).
There is no malware scanner in this build; quarantine means "never served or sent to AI until the job validates it".
Original blobs stay private; no public download URLs. Job payloads carry resource IDs, never arbitrary URLs
or commands. Jobs recheck scope and eligibility before reading or committing.

## Components
- Identity: users, memberships and bootstrap admin, no public self-service organisation creation in v1.
- Evidence: validated ingestion, checksum, storage, revisions and deletion orchestration.
- Extraction: PDF text/OCR into source spans; structured claims proposed separately.
- Analysis: retrieval, candidate pairing, contradiction checks and conclusion assessments.
- Coverage: deterministic domain computations against a plan version.
- Review: relationship decisions, claim confirmation, tasks and conclusion decisions.
- Audit/export: append-only events, signed snapshots and access-controlled export jobs.

## Repository to create
```
apps/web/src/{features,components,api,auth,styles}
apps/functions/src/{http,services,repositories,providers,jobs,security}
packages/contracts   zod schemas + inferred types shared by web and functions
packages/domain      pure domain logic (coverage, spans, state machines, scope checks); no Firebase imports
tests/{unit,integration,e2e,evaluation}
infra   firebase.json, firestore.rules, firestore.indexes.json, storage.rules, emulator config
```
Keep supplied docs, fixtures, design, prompts and project skills intact. Domain logic lives in
`packages/domain` and services, not in handlers or React components.

## Transaction and job model
In one Firestore transaction write the domain mutation, audit event (incrementing the project audit counter
and chaining the hash) and an outbox job document. A Firestore-triggered dispatcher enqueues pending outbox
entries to Cloud Tasks. Job dedupe key is the outbox document ID; effects are guarded by a deterministic
effect-key document created in the committing transaction, plus a revision check. Delivery is at-least-once.
Retry with backoff 3 times; final failure visible with retry action. Never mark partial extraction complete.
Job progress is pollable (or listened to) from the job document. Use version/precondition checks for reviews.
A conflicting update returns 409, preserving both users' work. Respect Firestore transaction limits: bulk
cascades run as resumable idempotent batches with explicit progress state.

## Retrieval
Start with scoped Firestore queries on project-path collections plus in-function filtering and keyword
matching over eligible revision text. Add embeddings or an external search service only after baseline
evaluation and a new ADR. Any vector store must enforce organisation, project and eligible revision filters
before retrieval, not after sending candidates to an external model. Cache keys include scope, snapshot hash,
prompt version and provider/model ID. Invalidate on eligibility changes.

## AI adapter
Define extractClaims, suggestRelationships and assessClaim methods returning typed objects (zod-validated;
unparseable output fails closed). Implement MockProvider (fixture-driven, visibly labelled) and one
LiveProvider selected at configuration. No model agents with shell, browser, email or database tools.
Provider receives minimum necessary evidence. Capture prompt version, model identifier, input snapshot hash,
elapsed time and token/cost metadata where available. Do not log raw protected material. Build timeout, rate
limit and budget controls. Provider keys live in Secret Manager / function secrets only.

## Deployment and scaling
Firebase Hosting for the static frontend; Functions, Firestore, Storage and Cloud Tasks in one region chosen
by the owner. Blaze plan required; owner sets budget alerts first. Cap function concurrency and max instances.
Long jobs must fit function timeouts or be split into resumable steps. No promise of free hosting.
