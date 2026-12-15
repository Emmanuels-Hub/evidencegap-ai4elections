# EvidenceGap: Technical Documentation

Track 5, Election Observation and Citizen Accountability. Prototype, synthetic data only. Written 2026-12-13 and
follows the organisers' `ARCHITECTURE.md` and `API_REFERENCE_TEMPLATE.md` templates.

- **Live demo (Azure):** https://evidencegap-aggsecg5bfadhsbk.southafricanorth-01.azurewebsites.net . A small Node.js web app on Azure App Service (Linux, Free F1, South Africa North) that serves the built web app and forwards `/api/*` to the Firebase backend. Source: `deploy/azure/`.
- **Live demo (Firebase):** https://evidencegap-pilot-7k2.web.app (Firebase Hosting and Cloud Functions, us-central1; the labelled **mock AI** (deterministic stand-in, no outside calls; chosen by the owner to avoid AI cost; the live OpenAI provider is built and switchable with `PROVIDER_MODE=live`); synthetic data). Ask the team for a demo sign-in.
- **Local demo:** `npm install` then `npm run demo` (emulators, labelled mock AI, no outside calls). Details in `README.md`.
- Related documents: [Methodology](METHODOLOGY.md) · [Evidence](EVIDENCE.md) · [System card](MODEL_CARD.md) · [Safety and limitations](SAFETY_AND_LIMITATIONS.md) · [Data sheet](DATASHEET.md) · [Architecture diagram](architecture.svg) · [API contract](../docs/API_CONTRACT.md) · [Data model](../docs/DATA_MODEL.md) · [State machines](../docs/STATE_MACHINES.md) · [Security](../docs/SECURITY.md) · [Decisions](../docs/DECISIONS.md).

## 1. Overview
EvidenceGap helps observer groups answer one question before anyone speaks in public: **what do the submitted reports actually support, and what is missing?**

- Observers send short structured reports under a made-up label (no name required). Each report is stored exactly as written, with a SHA-256 fingerprint.
- The AI **suggests** claims (who, what, where, when) and a triage category and severity. Every suggestion points to the exact words it came from. A reviewer confirms, changes or rejects it.
- Coverage is counted against an explicit plan of expected observations (place × event × time window). Missing slots are shown as **unknown**, never as wrongdoing.
- A draft statement (for example "All 40 polling units opened at 08:30") is checked against a frozen snapshot of confirmed evidence. The result is supported, not supported, insufficient or out of scope. It stays a suggestion until a reviewer decides, and only then can it be exported.
- It never decides winners, validity or fraud, and never identifies voters.

## 2. Components
| Component | Technology | Responsibility |
|---|---|---|
| Web app (`apps/web`) | React 19, TypeScript, Vite, Tailwind | Screens for contributor, analyst, reviewer and admin; five languages (English, Pidgin, Hausa, Yorùbá, Igbo); offline drafts; Listen button |
| API (`apps/functions`, function `api`) | Cloud Functions for Firebase v2, Node 22 | The only way to read or write data. Verifies the sign-in token, membership, role, organisation and project on every call |
| Job worker (function `dispatchJob`) | Firestore-triggered function plus an outbox collection | Claim and triage proposals, relationship analysis, conclusion assessment, exports, deletion |
| Domain logic (`packages/domain`) | TypeScript, pure functions | Coverage, conclusion rules, citation validation, state machines. Tested without Firebase |
| Contracts (`packages/contracts`) | TypeScript and zod schemas | Request, response and AI-output schemas shared by web and API |
| Data | Cloud Firestore | Records, immutable revisions, decisions, audit log. Clients cannot write (security rules deny all client writes) |
| Files | Cloud Storage | Original uploads (private, checksummed) and exports. No public URLs |
| Sign-in | Firebase Authentication | Email and password. Roles are stored per project on the server, not in the token |
| AI provider | One interface, two implementations | **Mock** (deterministic, free, default, labelled on screen) and **live** (OpenAI, strict JSON-schema output, no tools). An Azure OpenAI variant is built and unit-tested but not used |

## 3. Data flow
1. The observer's browser sends the report text with a sign-in token and an `Idempotency-Key` (`POST /evidence`). A repeat send returns the same record instead of a duplicate.
2. The API checks the role and project, stores the original and its fingerprint, writes an audit entry, and queues a job in the same transaction.
3. The worker removes phone numbers and email addresses, then sends the text to the AI provider as **data, not instructions**. Output must match the schema, and every quoted span must exist in the source; otherwise it is refused and nothing is stored.
4. A reviewer confirms, changes or rejects each suggestion. Each decision is a new immutable revision with the reviewer and a reason.
5. Coverage, the state map and conclusion checks are computed by `packages/domain` from confirmed decisions only.
6. Exports are rebuilt and re-checked at download time. If a source was excluded or deleted afterwards, the export is refused as stale.

## 4. Models and logic
- **AI tasks:** claim extraction, triage category and severity, wording similarity between reports, and a first reading of a draft statement. All are suggestions.
- **Rules that override the AI:** the final label of a conclusion comes from code that counts supporting, contrary, conflicting and missing slots in the frozen snapshot. If the model and the rules disagree, the rules win and the screen says so. Claims about validity, fraud, results or identity are always "out of scope".
- **Confidence is not probability.** "Unknown" (no report) and "processing failed" are separate states.
- **Live model:** the hosted demo runs the mock AI to avoid cost; when switched to live it was configured with `gpt-5.4-nano` (lowest cost). Evaluations in `EVIDENCE.md` used `gpt-5.4-mini`. Temperature and prompts are fixed in code; the key is stored in Secret Manager.
- **Evaluation:** labelled cases in `fixtures/eval/`, run with `npm run eval`; triage on the organisers' starter incidents (`docs/TRIAGE_EVAL.md`); 20 sentences in four Nigerian languages (`docs/LANGUAGE_EVAL.md`). Results and failure cases are in `EVIDENCE.md`.

## 5. Human oversight points
| Point | Who | What they can do |
|---|---|---|
| Claim suggestions | Reviewer | Confirm, change (reason required) or reject |
| Triage suggestions | Reviewer | Confirm, change severity or category, or reject |
| Related-report suggestions | Reviewer | Confirm or reject; similar wording alone is never treated as dependence |
| Conclusion assessment | Reviewer | Accept, revise (reason) or reject; export only after a decision |
| Plan of expected observations | Admin | Versioned; old versions kept |
| Exclude or delete a source | Reviewer or admin | Dependent assessments and exports become stale |
| Report a problem | Anyone, answered by the reviewer role | Written reply required; the reporter sees the state |
Named roles and escalation: `docs/ROLES_AND_ESCALATION.md`.

## 6. Security and privacy design
- **Scope on every call:** organisation and project are checked server-side on every route and every job. Cross-project IDs return 404, so existence is not revealed.
- **No client writes:** Firestore and Storage rules deny all client writes; only functions write.
- **Secrets:** the OpenAI key is in Google Secret Manager and only attached in live mode. No key is in the browser or the repository.
- **Prompt injection:** report text is wrapped and treated as data; the model has no tools; output is schema-checked and every citation is verified against the source.
- **Data minimisation:** reporters use a made-up label; phone numbers and emails are removed before any AI call; the audit log never contains report text; small counts are hidden on maps.
- **Uploads:** allow-listed types (text, PDF, PNG, JPEG), 5 MB maximum, checksummed, never public.
- **Deletion:** permanent deletion runs as a job and leaves a minimal record (no content).
- **Data protection:** `docs/DATA_PROTECTION_STATEMENT.md` (Nigeria Data Protection Act 2023; not reviewed by a lawyer).
- **Checks run:** security rules tests, cross-project tests and an axe accessibility scan in the end-to-end suite. No independent penetration test yet.

## 7. Deployment and operations
- **Azure (front end only):** `deploy/azure/server.js` serves the static build and proxies `/api/*`; build and package with `npm run build -w @evidencegap/web` then `node deploy/azure/package.mjs`; upload `deploy/azure/app.zip` to the App Service. The data, sign-in, jobs and AI provider stay on Firebase. Moving them to Azure (Functions, Cosmos DB, Blob Storage, Azure OpenAI) is planned work, not done.
- **Hosted (backend):** Firebase project `evidencegap-pilot-7k2`. Hosting serves the web build and rewrites `/api/**` to the `api` function. Functions run in us-central1 (512 MiB, at most 10 instances for `api` and 5 for jobs). Health check: `GET /api/v1/health/live`.
- **Mode:** the hosted demo currently runs `PROVIDER_MODE=mock`; `PROVIDER_MODE=live` turns on the live AI (key from Secret Manager); `SYNTHETIC_MODE=true` marks the deployment as demo-only.
- **Deploy:** `npm run predeploy` (11 checks), then `firebase deploy`. Runbook: `docs/DEPLOY_RUNBOOK.md`; restore: `docs/RUNBOOK_RESTORE.md`.
- **Demo data:** `scripts/load-hosted.ps1` loads the synthetic 40-place scenario through the real API (owner runs it).
- **Tests:** `npm test` (328 unit tests), `npm run test:integration` (emulators), `npm run e2e` (13 browser tests including accessibility), `npm run eval`.

## 8. Scalability and sustainability
- Serverless: functions scale with traffic, and jobs are queued, so a surge of reports does not block the screen.
- Cost: no fixed servers. The AI call is the main cost, and the mock mode makes development free.
- Portability: storage sits behind small interfaces (`DocStore`, `BlobStore`), so moving to Azure (Functions, Cosmos DB, Blob Storage, Azure OpenAI) is planned work, not a rewrite.
- Languages: interface text lives in one translation file per language; new languages need no code changes.
- **Before real use:** native-speaker review of translations, testing with real observers, an independent security review, a legal basis under NDPA 2023, a region nearer Nigeria, and organisational approval.

## 9. Decisions log (ADR)
Full log: `docs/DECISIONS.md`. Key decisions:
| ID | Decision | Why |
|---|---|---|
| ADR-10 | Firebase (Functions, Firestore, Storage, Auth) with queued jobs; no Python or PostgreSQL | One managed platform, emulators for fully offline tests |
| ADR-11 | JSON evidence submission plus raw-byte upload instead of multipart | Simpler validation and idempotency |
| — | AI proposes, humans decide; decisions are immutable revisions | Accountability and a full audit trail |
| — | Rules override the model for conclusion labels | The model can be wrong; counting is checkable |
| — | Mock and live providers behind one interface | Free, repeatable tests; the live model is swappable |

---

## API reference: EvidenceGap API v1

Base URL: `https://evidencegap-pilot-7k2.web.app/api/v1` (hosted) or the emulator URL printed by `npm run dev`.
Auth: `Authorization: Bearer <Firebase ID token>` on every route except health. Format: JSON, UTF-8 (raw bytes for file upload).

### Conventions
- **Errors:** `{"error": {"code": "string", "message": "string", "field_errors": [], "request_id": "string"}}`. No stack traces.
- **Status codes:** 200/201/202 OK | 400 invalid | 401 not signed in | 403 role too low | 404 not found or not your project | 409 stale version or idempotency mismatch | 413 too large | 415 type not allowed | 422 failed validation | 429 rate limited | 503 dependency down.
- **Lists:** `{items: [], next_cursor}`, `limit` 1–100 (default 25).
- **Writes:** `Idempotency-Key` header required on creating requests; `expectedVersion` on changes to versioned records.
- **Time:** RFC 3339; responses in UTC. **Versioning:** `/v1`.

All project routes start with `/organisations/{orgId}/projects/{projectId}` (shortened to `…` below).

### Endpoints
| Method and path | Role | Purpose |
|---|---|---|
| `GET /health/live` | none | `{"status":"ok","providerMode":"mock|live","synthetic":true}` |
| `GET …` | member | Project summary and your role |
| `POST …/plans/preview` · `POST …/plans` · `POST …/plans/exclusions` | admin | Check, commit or narrow the plan of expected observations (CSV or JSON, max 400 slots) |
| `GET …/coverage` | analyst+ | Received vs applicable slots, missing list, denominator label, limitation note |
| `POST …/evidence` | contributor+ | Submit a report: `{text, pseudonym, originKind, eventTime?}` or file bytes (max 5 MB) → 202 `{evidenceId, jobId, duplicate}` |
| `GET …/evidence` · `GET …/evidence/{id}` | member | List or read reports (contributors see only their own) |
| `POST …/evidence/{id}/revisions` | analyst+ | Correct the text; earlier claims are superseded |
| `POST …/evidence/{id}/eligibility` · `DELETE …/evidence/{id}` | reviewer+ / admin | Exclude, withdraw or delete a source |
| `GET …/claims` · `POST …/claims/{id}/review` | analyst+ / reviewer+ | Read and decide claim suggestions |
| `GET …/triage` · `POST …/triage/{id}/review` | analyst+ / reviewer+ | Read and decide triage suggestions |
| `GET …/relationships` · `POST …/relationships/analyse` · `POST …/relationships/{id}/review` | analyst+ / reviewer+ | Related-report suggestions |
| `GET/POST …/conclusions` · `GET/PATCH …/conclusions/{id}` | analyst+ | Draft statements |
| `POST …/conclusions/{id}/assess` · `GET …/conclusions/{id}/assessments` · `GET …/assessments/{id}` | analyst+ | Check a statement against a frozen snapshot |
| `POST …/assessments/{id}/review` | reviewer+ | Accept, revise or reject an assessment |
| `POST/GET …/exports` · `GET …/exports/{id}` · `GET …/exports/{id}/download` | reviewer+ | Build and download Markdown or JSON exports (re-checked at download) |
| `POST/GET …/complaints` · `PATCH …/complaints/{id}` | member / reviewer+ | Report a problem and answer it |
| `GET/POST …/tasks` · `GET/PATCH …/tasks/{id}` · `GET …/assignable` | analyst+ | Verification tasks for people in the project |
| `GET/POST …/members` · `PATCH/DELETE …/members/{id}` | admin | Memberships and roles (the last admin cannot be removed) |
| `GET …/jobs/{id}` · `POST …/jobs/{id}/retry` | member / reviewer+ | Job status and retry |
| `GET …/audit` · `GET …/deletions` | reviewer+ / admin | Audit log (no report text) and deletion records |

Example: submit a report
```http
POST /api/v1/organisations/demo-org/projects/demo-project/evidence
Authorization: Bearer <token>
Idempotency-Key: 7f9c…
Content-Type: application/json

{"text": "PU-012: voting started at 08:40; queue of about 60.", "pseudonym": "Observer Kite", "originKind": "observer_report"}
```
Response `202`
```json
{"evidenceId": "…", "jobId": "…", "duplicate": false}
```

### Privacy notes
Logged: request ID, route, status, timing, token counts. Not logged: report text, AI prompts or outputs. Retention periods are proposals in `docs/DATA_PROTECTION_STATEMENT.md`. Deletion: a reviewer excludes or an admin deletes a source; permanent deletion leaves only a minimal record.

### Changelog
| Version | Date | Change |
|---|---|---|
| v1 | 2026-12-13 | Hosted demo deployed; first with live AI (`gpt-5.4-nano`), then switched to the mock AI the same day to avoid cost |
