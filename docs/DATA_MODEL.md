# Data model specification
Implemented in Firestore (ADR-10). Each "table" below is a collection; read the constraint column as an
invariant that domain services must enforce, since Firestore has no foreign keys. Types and validation live
in `packages/contracts` (zod); this Markdown is not executable.
All IDs are UUIDs (document IDs); timestamps are Firestore Timestamps in UTC; project display timezone
Africa/Lagos by default.
Layout: org-level collections under `orgs/{orgId}/...`; every project-owned document lives under
`orgs/{orgId}/projects/{projectId}/<collection>/{id}` and also stores `orgId` and `projectId` fields.
Services must load every referenced parent through the same project path and reject mismatches
(this replaces composite foreign keys). "unique" means a deterministic document ID or a guard document
written in the same transaction.

| Table (collection) | Important fields / constraints |
|---|---|
| organisations | id, name, retention_days; deletion policy required before pilot |
| users | id, firebase_uid unique, display_name; minimal personal data |
| org_memberships | org_id, user_id unique pair, admin flag |
| projects | id, org_id, name, timezone, active_plan_version_id, version |
| project_memberships | project_id, org_id, user_id unique pair, role |
| locations | id, project_id, external_code unique per project, label |
| plan_versions | id, project_id, version unique per project, created_by, reason |
| expected_slots | id, plan_version_id, location_id, event_type, starts_at, ends_at, applicable, exclusion_reason |
| sources | id, project_id, pseudonym, origin_kind, protected_identity_ref nullable |
| evidence | id, project_id, source_id, kind, submitted_by, event_time nullable, received_at, current_revision_id, eligibility |
| evidence_revisions | id, evidence_id, sequence, blob_key, sha256, text, extraction_status, created_by, reason |
| source_spans | id, revision_id, start_char, end_char, page nullable, bbox nullable |
| upload_receipts | id, project_id, evidence_id, checksum, idempotency_key, submitted_by |
| claims | id, evidence_revision_id, source_span_id, proposition, location_id nullable, event_type, event_time, value_json, state |
| claim_revisions | id, claim_id, sequence, structured_json, reason, actor_id |
| slot_observations | slot_id, claim_revision_id, confirmed_by; unique pair, eligibility checked dynamically |
| relationships | id, left_claim_id, right_claim_id, kind, proposed_by_run, state, reason |
| analysis_runs | id, project_id, type, snapshot_id, provider, model, prompt_version, status, error_code, metrics_json |
| snapshots | id, project_id, plan_version_id, revision_manifest_json, sha256, created_at, invalidated_at |
| conclusions | id, project_id, title, version, draft_text |
| assessments | id, conclusion_id, conclusion_version, run_id, atomic_claims_json, freshness, review_state |
| review_decisions | id, assessment_id, version, action, final_labels_json, reason, actor_id; append-only |
| verification_tasks | id, project_id, assessment_id nullable, assignee_id nullable, title, status, due_at, version, resolution |
| task_evidence | task_id, evidence_revision_id unique pair |
| audit_events | id, project_id, sequence unique per project, actor_id nullable, action, entity_id, metadata_json, prev_hash, event_hash |
| exports | id, snapshot_id, decision_id, storage_key, status, invalidated_at, created_by |
| outbox_jobs | id, project_id, dedupe_key unique, payload_json, status, attempts, available_at |
| idempotency_records | org_id, project_id, actor_id, route, key unique tuple, request_hash, response_json, expires_at |

## Important constraints
- source span offsets are Unicode code-point indices, start inclusive/end exclusive, on stored text.
  JavaScript strings are UTF-16: always use the shared `packages/domain` span helpers (iterate by code point);
  never slice by naive string index for non-BMP content.
- PDF page numbers are 1-based; bounding boxes normalized [0,1] with top-left origin when available.
- Evidence eligibility: active, excluded, withdrawn, deletion_pending, deleted. Only active enters retrieval.
- Duplicate upload does not create another independent observation; unique receipt operation key handles retries.
- Relationship kinds: possible_duplicate, shared_origin, possible_contradiction, corroborates, unrelated.
- No referenced evidence document is hard-deleted while referenced; the deletion service writes tombstones and
  resolves derived records (resumable batches).
- Server-generated timestamps and actor IDs; never accept actor or organisation ownership from request body.
- Declare composite indexes in `firestore.indexes.json` for project/event_type/location, job status/available_at
  and audit project/sequence. No full-text index in v1 (see ARCHITECTURE retrieval).
- Audit sequence comes from a per-project counter document incremented in the same transaction as the
  mutation. Firestore rules deny all client writes, and audit documents are only ever created by functions
  (never updated or deleted in normal operation). Hash chaining is tamper-evident against some changes, not
  protection from a fully privileged project administrator.
- Firestore transaction limits (500 writes) apply: split cascades into idempotent resumable batches.

## Migration rules
Firestore is schemaless: every document carries `schemaVersion`. Use additive, backwards-compatible changes;
for breaking changes run an idempotent, resumable migration job, back up first (managed export), and test
against the last release's data and a fresh emulator. Store schema version with exports.
Application admin can remove membership but cannot alter historical actor identities. Deleted users become
pseudonymous tombstones where retention permits; do not retain unnecessary identifying metadata.
