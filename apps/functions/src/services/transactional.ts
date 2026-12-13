import { computeEventHash, GENESIS_HASH, type AuditEventInput, type Scope } from "@evidencegap/domain";

/** Minimal transaction surface so services are testable without Firestore. */
export interface Tx {
  get(path: string): Promise<Record<string, unknown> | null>;
  set(path: string, data: Record<string, unknown>): void;
  /** Deleting a document that does not exist is a no-op, so purge steps can be repeated safely. */
  delete(path: string): void;
}

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const auditCounterPath = (s: Scope) => `${base(s)}/meta/audit`;
export const auditEventPath = (s: Scope, seq: number) => `${base(s)}/audit_events/${String(seq).padStart(12, "0")}`;
export const outboxPath = (s: Scope, key: string) => `${base(s)}/outbox_jobs/${key}`;

export interface AuditRequest {
  actorId: string | null;
  action: string;
  entityId: string;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Appends the next audit event inside the caller's transaction. The counter document is read and written in
 * the same transaction, so concurrent writers are serialised by Firestore (one retries) and sequences never
 * duplicate. Call this in the SAME transaction as the domain mutation.
 */
export async function appendAuditEvent(tx: Tx, scope: Scope, req: AuditRequest, nowIso: string): Promise<number> {
  const counter = await tx.get(auditCounterPath(scope));
  const last = typeof counter?.["sequence"] === "number" ? counter["sequence"] : 0;
  const prevHash = typeof counter?.["lastHash"] === "string" ? counter["lastHash"] : GENESIS_HASH;
  const sequence = last + 1;
  const input: AuditEventInput = {
    sequence, actorId: req.actorId, action: req.action, entityId: req.entityId, metadata: req.metadata ?? {}, at: nowIso,
  };
  const eventHash = computeEventHash(prevHash, input);
  tx.set(auditEventPath(scope, sequence), { ...input, orgId: scope.orgId, projectId: scope.projectId, schemaVersion: 1, prevHash, eventHash });
  tx.set(auditCounterPath(scope), { sequence, lastHash: eventHash, orgId: scope.orgId, projectId: scope.projectId, schemaVersion: 1 });
  return sequence;
}

export interface OutboxRequest {
  /** Deterministic key; also the document ID, so a repeated enqueue cannot create a second job. */
  dedupeKey: string;
  type: string;
  /** Resource IDs only, never URLs or commands. */
  resourceIds: Record<string, string>;
  /** Extra non-sensitive fields, e.g. submittedBy for job visibility. */
  extra?: Record<string, string | number | boolean | null>;
}

/** Enqueues a pending job in the caller's transaction. Returns false when the dedupe key already exists. */
export async function enqueueOutboxJob(tx: Tx, scope: Scope, req: OutboxRequest, nowIso: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.dedupeKey)) throw new Error("invalid dedupe key");
  const path = outboxPath(scope, req.dedupeKey);
  if (await tx.get(path)) return false;
  tx.set(path, {
    schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, type: req.type, resourceIds: req.resourceIds,
    status: "queued", attempts: 0, availableAt: nowIso, createdAt: nowIso, ...(req.extra ?? {}),
  });
  return true;
}
