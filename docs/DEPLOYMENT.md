# Deployment and operations
## Local first
M0 must provide the Firebase Emulator Suite (Auth, Firestore, Functions, Storage, Hosting where useful) with
no cloud account required; frontend runs Vite. Provide .env.example without secrets. Demo seed is explicit
and cannot run against production unless owner intentionally enables it. Synthetic mode must be visible in
the UI. Emulator trust is allowed only in development; production startup rejects emulator/bypass settings.

## Hosted staging
Firebase Hosting for the frontend; Functions (2nd gen), Firestore, Cloud Storage, Cloud Tasks and Secret
Manager in the owner-chosen region. Blaze plan required: set budget alerts, max function instances and
storage limits before first deploy. Configure Firebase production audience, authorised domains, secrets,
rules and indexes deploy, and App Check. Use separate staging and production Firebase projects.
Provider configuration may be mocked in staging; never silently market that as live analysis.
No deployment happens without owner authorisation.

## CI to implement
Install from lockfile (`npm ci`) → lint/type checks → domain unit tests → Firestore rules tests and
integration tests against emulators → contracts validation → frontend build → E2E synthetic workflow →
dependency/secret scan. Live model eval is an explicit budgeted job and is required before enabling a new
model/prompt in production. Do not run secret-using tests on untrusted fork code. Keep previous release available.

## Observability
Structured request/job IDs, latency, queue age, processing failure counts, retry count, model tokens/cost,
stale-assessment count and export failures. No evidence text, tokens, emails or original filenames in logs.
Health/live reports process health; health/ready checks critical dependencies without exposing credentials.
Suggested initial alerts: oldest queued job >5min, failure rate >5% over 10min, budget >80%, storage >80%.
These are initial operational thresholds to tune, not service-level commitments.

## Backup and recovery
Scheduled Firestore managed exports to a locked-down bucket and Storage object versioning, with retention.
Cloud Tasks queue is rebuildable from outbox documents. Proposed pilot RPO 24h/RTO 8h subject to
demonstrated restore. Test synthetic restore into an isolated project, replay deletion ledger and validate
file checksums, snapshot integrity and membership before reopening.
Roll back by redeploying the previous function/hosting release; rules and data-shape changes must stay compatible.

## Production gate
Require owner-approved budget/region, tested restore, privacy/retention decisions, access review, live
model evaluation, pilot feedback, threat-model review and documented operator escalation. No live
electoral deployment or institutional endorsement is implied by a passing prototype demo.

> Update 2026-12-01: the practical, step-by-step version for this project is `docs/DEPLOY_RUNBOOK.md`; the architecture and the Azure position are in `submission/ARCHITECTURE.md`. Nothing has been deployed.
