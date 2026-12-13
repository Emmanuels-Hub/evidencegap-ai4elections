# API contract v1
Base `/api/v1`, served by one HTTPS Cloud Function (`api`) behind a Firebase Hosting rewrite (ADR-10).
Because project documents live under `orgs/{orgId}/projects/{projectId}`, project-scoped routes carry the
organisation: `GET /organisations/{oid}/projects/{pid}` (M0, implemented) replaces `GET /projects/{pid}`, and
later `/projects/{pid}/...` routes become `/organisations/{oid}/projects/{pid}/...` (record changes here as
they are built). Non-members receive 404, never 403, so project existence is not revealed.
JSON UTF-8 except multipart evidence upload. Bearer Firebase ID token required except
`GET /health/live`. Verify token, membership, role and resource project on every request.
List envelope `{items: [], next_cursor: null}`; opaque cursors, default limit 25, max 100.
Error `{error:{code,message,field_errors:[],request_id}}`; no stack traces or protected values.
Dates RFC3339 with offsets; response UTC. UUID path identifiers. Unknown/cross-project objects return 404.
Use 401 unauthenticated, 403 insufficient role, 409 stale version/idempotency mismatch, 413 oversized,
415 disallowed type, 422 semantic validation, 429 rate limit, 503 dependency unavailable.

## Permissions
Contributor: submit evidence, read own submissions, view/respond to tasks assigned to self.
Analyst: read project evidence, import no membership changes, propose claims/relationships/conclusions/tasks.
Reviewer: analyst rights plus confirm claims/relationships, decide assessments, approve export, exclude evidence.
Admin: reviewer rights plus plan/membership/settings/deletion. Roles are cumulative except contributor visibility.
Task assignee must belong to project. No observer can fetch someone else's evidence through a task link.

## Endpoints
| Method/path | Role | Request → response |
|---|---|---|
| GET /me | any | user and authorised organisations/projects |
| POST /organisations/{oid}/projects | admin | name, timezone → 201 project |
| GET /organisations/{oid}/projects/{pid} | member | project settings and role |
| GET/POST /projects/{pid}/members | admin | user_id, role → membership |
| DELETE /projects/{pid}/members/{uid} | admin | revoke; cannot remove last admin |
| POST /organisations/{oid}/projects/{pid}/plans/preview | admin | Implemented at M2. JSON `{slots:[...]}` or `{csv:"..."}` (ADR-11 style, no multipart) → `{valid, errors[{row,field,message}], counts}`; stores nothing |
| POST /organisations/{oid}/projects/{pid}/plans | admin | Implemented at M2. `{slots|csv, reason}` + `Idempotency-Key` → 201 `{planVersionId, version, counts}`; 422 with row errors; max 400 slots |
| POST /organisations/{oid}/projects/{pid}/plans/exclusions | admin | Implemented at M2. `{slotKeys, reason}` + `Idempotency-Key` → new plan version with those slots not applicable; prior version unchanged |
| GET /organisations/{oid}/projects/{pid}/coverage | analyst+ | Implemented at M2: `eventType` filter only (no cutoff yet). Returns received/applicable, percent or N/A with reason, denominator label, missing and not-applicable slots, separate location measure, limitation note |
| POST /organisations/{oid}/projects/{pid}/evidence | contributor+ | Implemented at M1 (ADR-11). JSON `{text, pseudonym, originKind, eventTime?}` OR raw file bytes with `Content-Type` (text/plain, application/pdf, image/png, image/jpeg; max 5 MB) and `X-Source-Pseudonym`, `X-Origin-Kind`, `X-Event-Time?` headers. `Idempotency-Key` required. → 202 `{evidenceId, jobId, duplicate}`; 400/413/415/429 |
| GET /organisations/{oid}/projects/{pid}/evidence | member | Implemented at M1. `limit` 1-100, opaque keyset `cursor`; contributors see only their own |
| GET /organisations/{oid}/projects/{pid}/evidence/{eid} | permitted member | Implemented at M1: current revision text, job, status (spans and claims arrive in M2) |
| GET /projects/{pid}/evidence/{eid}/download | permitted member | short-lived protected download; audit access |
| POST /organisations/{oid}/projects/{pid}/evidence/{eid}/revisions | analyst+ | Implemented at M2. `{correctedText, reason, expectedVersion}` (428 if absent, 409 if stale) → 201 new revision; earlier claims superseded; claim proposal queued |
| POST /organisations/{oid}/projects/{pid}/evidence/{eid}/eligibility | reviewer+ | Implemented at M3. `{eligibility: active|excluded|withdrawn, reason, expectedVersion}`; withdrawn is terminal; deletion/purge not yet built. Effects are read-time (coverage, relationship staleness); assessments and exports will be marked stale in M4/M5 |
| DELETE /projects/{pid}/evidence/{eid} | admin | deletion request → 202 purge job |
| POST /organisations/{oid}/projects/{pid}/claims/{cid}/review | reviewer+ | Implemented at M2. `{decision: confirmed|rejected, corrected?, reason?, expectedVersion}` → claim; 428/409/422 as in STATE_MACHINES |
| GET /organisations/{oid}/projects/{pid}/claims?evidenceId= | analyst+ | Implemented at M2: claims with state, version, exact quote and span, structured fields |
| POST /organisations/{oid}/projects/{pid}/relationships/analyse | analyst+ | Implemented at M3. `Idempotency-Key` required; whole-project deterministic run (no `evidence_ids` filter yet) → 202 `{jobId}` |
| GET /organisations/{oid}/projects/{pid}/relationships | analyst+ | Implemented at M3: `kind`/`state` filters; each item has `stale`, `similarity` (ranking signal) and `independence: not_established` |
| POST /organisations/{oid}/projects/{pid}/relationships/{rid}/review | reviewer+ | Implemented at M3. `{decision, reason?, expectedVersion}`; 428/409 (also when stale)/422 (rejection needs a reason) |
| POST /organisations/{oid}/projects/{pid}/conclusions | analyst+ | Implemented at M4 (ADR-14). `{title, draftText, scope:{referenceDate, utcOffset, planVersionId?, eventType?, onTimeBy?, cutoff?}}` + `Idempotency-Key` → 201. Date and UTC offset are required: timezones are never guessed |
| GET /organisations/{oid}/projects/{pid}/conclusions[/{cid}[/assessments]] | analyst+ | Implemented at M4 |
| PATCH /organisations/{oid}/projects/{pid}/conclusions/{cid} | analyst+ | Implemented at M4. `{expectedVersion, title?, draftText?, scope?}` (428/409) → new conclusion version; earlier versions and their assessments are kept |
| POST /organisations/{oid}/projects/{pid}/conclusions/{cid}/assess | analyst+ | Implemented at M4. `{expectedVersion}` + `Idempotency-Key` → 202 `{assessmentId, snapshotId, jobId, status:"queued"}` |
| GET /organisations/{oid}/projects/{pid}/assessments/{aid} | analyst+ | Implemented at M4: atomic claims with label, model-proposed label, rationale, scope, counts, citations (exact slices), limitations, provider mode/model/prompt version, `freshness` (fresh/stale/invalidated, recomputed on every read), review state and append-only decisions |
| POST /organisations/{oid}/projects/{pid}/assessments/{aid}/review | reviewer+ | Implemented at M4. `{action: accept|revise|reject, finalLabels?, reason?, expectedVersion}`; accept/revise need a fresh assessment; "supported" can never be set beyond the evidence rules; revise and reject need a reason |
| POST /organisations/{oid}/projects/{pid}/tasks | analyst+ | Implemented at M3 (ADR-13). `{title, description?, assigneeId?, dueAt?, evidenceIds?, relationshipId?}` + `Idempotency-Key`; assignee must be an active member of this project |
| GET /organisations/{oid}/projects/{pid}/tasks[/{tid}] | member | Implemented at M3. Contributors see only tasks assigned to them and only links to evidence they submitted |
| PATCH /organisations/{oid}/projects/{pid}/tasks/{tid} | analyst+ or assigned contributor (restricted fields) | Implemented at M3. `{expectedVersion, status?, resolution?, assigneeId?, reason?, evidenceIds?, claimsNewObservation?}`; transitions per docs/STATE_MACHINES.md |
| GET /organisations/{oid}/projects/{pid}/jobs/{jid} | permitted member (Implemented at M1) | queued/running/succeeded/failed/cancelled, progress, safe error |
| POST /organisations/{oid}/projects/{pid}/jobs/{jid}/retry | submitter or analyst+ (Implemented at M1) | failed job → 202 retry |
| GET /organisations/{oid}/projects/{pid}/audit | reviewer+ | paginated events (opaque cursor, limit 1-100), no metadata or protected content. Implemented at M0 |
| POST /organisations/{oid}/projects/{pid}/exports | reviewer+ | Implemented at M5 (ADR-15). `{assessmentId, format: markdown|json, expectedVersion}` where expectedVersion is the assessment's current decision version (428 if absent) + `Idempotency-Key` → 202 `{exportId, jobId, status}`. 409 unless the latest decision is accept or revise AND the assessment is fresh |
| GET /organisations/{oid}/projects/{pid}/exports[/{xid}] | reviewer+ | Implemented at M5. Status queued/building/ready/failed/invalidated; the source is re-validated on every read, so `downloadable` is true only while the export is ready AND still valid. `?assessmentId=` filters the list |
| GET /organisations/{oid}/projects/{pid}/exports/{xid}/download | reviewer+ | Implemented at M5. Streams the private file as an attachment (`Cache-Control: private, no-store`) after re-validating the source; 409 when invalidated; the download is audited |

## Mutation rules
Idempotency-Key required for upload, plan commit, assess, task creation and export. Same key+body returns
original result; same key+different body gives 409. Scope keys by actor/project/route, TTL 24h. Receipt and
outbox uniqueness persist beyond TTL to prevent duplicate effects. Review mutations use If-Match version
or expected_version; require one, return 428 if absent. Source corrections never mutate old text in place.

## Assessment example
Input: {"draft_text":"All 40 locations opened on time.","scope":{"plan_version_id":"UUID",
"event_type":"opening","quantifier":"all","cutoff":"2026-12-01T12:00:00+01:00"}}
Response run: {"assessment_id":"UUID","snapshot_id":"UUID","job_id":"UUID","status":"queued"}.
Completed assessment references schemas/assessment.schema.json. Opaque IDs shown above are explanatory;
test fixtures use human-readable identifiers and must be mapped to UUIDs by seed importer.

## Limits
Text 50,000 characters; PDF 20MB/100 pages; images 10MB/25 megapixels; draft conclusion 5,000 characters.
Bound decompression/pixel counts before processing. Initial quotas configurable: 10 uploads/minute/user,
5 assessments/minute/user, 2 concurrent runs/project. Return Retry-After and preserve drafts on failure.
No URL fetching endpoint in v1. Store uploaded filenames only as display labels, never storage paths.

## M7 additions (implemented locally)
All paths are under `/api/v1/organisations/{org}/projects/{project}`. Non-members get 404, low roles 403.
- `GET /members` (admin) -> `{items:[{uid,email,role,active,version,createdAt}]}`.
- `POST /members` (admin) body `{email, role}`: adds or reactivates an EXISTING account (404 if there is no account; no invitations or email are sent). 409 if already active.
- `PATCH /members/{uid}` (admin) body `{role, expectedVersion}`; `DELETE /members/{uid}` body `{expectedVersion}` revokes (the document is kept, inactive). Both 428 without `expectedVersion`, 409 on a stale one. The last active admin cannot be demoted or revoked (409); the guard re-reads admins inside the transaction.
- `GET /assignable` (analyst+): `{items:[{uid,email,role}]}` for the task assignee picker.
- `DELETE /evidence/{id}` (admin) body `{expectedVersion, reason, confirmation}`; `confirmation` must equal `DELETE <first 8 characters of the id>`. Returns 202 with a deletion record. The evidence is hidden at once (`deletion_pending`); a queued purge job removes it.
- `GET /deletions` (admin): deletion records and the minimal ledger export (`deletionId, evidenceId, sha256, mime, sizeBytes, requestedBy, requestedAt, purgedAt, reason, counts`).
- Evidence detail returns 404 once deleted and a content-free body while `deletion_pending`; lists exclude deleted evidence.

## H1 additions (implemented locally)
Paths are under `/api/v1/organisations/{org}/projects/{project}`.
- `GET /triage` (analyst+): `{items:[{evidenceId, version, state: proposed|confirmed|changed|rejected, suggestion:{category, severity 0-4, rationale, providerMode, model, promptVersion}, final|null, reason, decidedBy, personalData:{names, phones, emails}, excerpt}], summary:{minGroupSize, rows:[{category, total|null, bySeverity:[...]}], note}}`. The summary counts person-decided items only and returns `null` for any count under 5 (small-number suppression, with a second cell hidden when only one would be).
- `POST /triage/{evidenceId}/review` (reviewer+) body `{decision: confirmed|changed|rejected, category?, severity?, reason?, expectedVersion}`: 428 without `expectedVersion`, 409 if stale, 422 when a change or rejection has no reason. Each decision appends an immutable revision.
- `POST /exports` accepts `acknowledgePersonalData: true`. Without it, an export whose cited excerpts appear to name a person or contain a phone number or email returns 409 with a message starting `PERSONAL_DATA:`.
- Plans may now hold up to 2000 slots (was 400); slots are written in chunks before the plan version is activated.
Categories: logistics_delay, positive_practice, intimidation, information_gap, accessibility_barrier, equipment_failure, queue_management, other.

## H2 additions (implemented locally)
- Text submissions accept an optional `reportLanguage` (`en`, `pcm`, `ha`, `yo`, `ig`, `other`); anything else is a 400. It is stored on the evidence, returned in evidence summaries and details (`reportLanguage`, null when not given), and passed to the provider as a reading hint for extraction and triage. File uploads do not carry it yet.

## R8 additions (implemented locally)
- `POST /complaints` (any member) body `{kind: wrong_result|harmful_or_private|translation|bug|other, message (1-1000 chars), subjectType?, subjectId?}`; `Idempotency-Key` required (400 without, 409 if reused with a different body); at most 20 open reports per person (429). Returns 201 `{id}`.
- `GET /complaints` (any member): reviewers and admins get the whole queue, everyone else only their own; response `{items:[{id, kind, state: open|in_review|resolved|not_actionable, version, message, subjectType, subjectId, createdAt, mine, ownerRole: "reviewer", handledBy, decisionReason, decidedAt}], canManage}`.
- `PATCH /complaints/{id}` (reviewer+) body `{action: take|resolve|not_actionable, reason?, expectedVersion}`: 428 without `expectedVersion`, 409 if stale or already closed, 422 if closing without a reason. Each step appends an immutable revision; closed reports never change.
- Audit events `complaint.filed` and `complaint.updated` carry the kind and state, never the message. Permanent deletion of evidence replaces the message of complaints about it with "[removed: source deleted]" and keeps the record.
## R4 additions (implemented locally)
- Plan rows (JSON or CSV) accept an optional `state`: one of the 36 states or the FCT (spellings such as `akwa-ibom`, `Cross River State`, `FCT` and `Abuja` are normalised; an unknown value is a row-level validation error on field `state`). Existing plans without it keep working.
- `GET /coverage` now also returns `byState` (always 37 rows: `{state, code, inPlan, hidden, applicable|null, received|null}`), `byStateUnassigned` (expected slots with no state) and `byStateMinGroup` (5). A state with fewer than 5 expected slots has `hidden: true` and null counts; if exactly one state would be hidden and every slot has a state, the smallest shown state is hidden too.
