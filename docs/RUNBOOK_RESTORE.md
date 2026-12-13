# Runbook: restore from backup without resurrecting deleted evidence

Status: the **procedure and the replay mechanism are implemented and tested locally** (logical backup/restore drill on the
Firestore emulator, `tests/integration/m7-firestore.test.ts`, and `tests/unit/m7-deletion.test.ts`). It has **not** been
exercised against managed Firestore exports or a real project. Treat this as a design to rehearse, not as proven disaster recovery.

## Why this exists

Permanent deletion removes evidence from the live database. A backup taken before the deletion still contains it. Restoring
that backup naively would resurrect evidence the owner ordered purged. The **deletion ledger** is the minimal record that
lets a restore re-apply deletions.

## What the ledger contains (and nothing else)

`deletionId, evidenceId, sha256, mime, sizeBytes, requestedBy, requestedAt, purgedAt, reason, counts`.
No content, no quotes, no filenames, no pseudonyms. It is exported by an admin via `GET .../deletions` and is
never client-readable (`infra/firestore.rules`).

## Keep the ledger outside the database being restored

1. After every deletion (or on a schedule), an admin exports the ledger and stores it **separately from the backups** (a
   different bucket/account, with its own retention). A ledger kept only inside the database is lost with it.
2. Backups of the database follow the retention in `docs/SECURITY.md`. Backups older than that retention are destroyed.

## Restore procedure

1. Restore the backup into a **new, isolated** database/project. Do not point users at it yet.
2. Load the externally kept ledger entries for that project.
3. For each ledger entry run `replayDeletionLedger` (service in `apps/functions/src/services/deletion.ts`). It is idempotent:
   it first marks the evidence `deletion_pending` (hidden), then purges the document, derived records, redactions and
   the original blob (including a stray restored blob found by `sha256`), then writes the tombstone and ledger entry.
4. Verify: for each `evidenceId`, the evidence detail returns 404, list excludes it, no export or snapshot contains its
   claims, and a content sweep for a known marker from that evidence finds nothing (the unit test shows the sweep).
5. Only then switch traffic. Record the drill date, operator and results in `STATUS.md`.

## Limits to know

- Replay purges by ids in the ledger. It cannot purge something that was never ledgered (for example data removed outside
  the purge path).
- Scans used by the purge are capped at a few hundred documents per collection per project; very large projects need the
  batched job to run to completion (it is resumable; a failed job leaves the evidence hidden, never visible).
- Until a purge finishes, evidence is `deletion_pending`: hidden by the API, but the Firestore rules still allow
  analyst+ client reads of the document body (there is no client SDK in the shipped web app). Closing that window needs a
  rules change plus an index; recorded as a limitation.
