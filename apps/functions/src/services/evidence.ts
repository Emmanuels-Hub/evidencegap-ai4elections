import { createHash, randomUUID } from "node:crypto";
import type { SubmitMeta, SubmitResponse } from "@evidencegap/contracts";
import { sha256Hex, validateUpload, type Scope } from "@evidencegap/domain";
import type { AiProvider } from "../providers/types.js";
import type { BlobStore, DocStore } from "./store.js";
import { appendAuditEvent, enqueueOutboxJob, type Tx } from "./transactional.js";

export const RATE_LIMIT_PER_MINUTE = 10;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const evidencePath = (s: Scope, id: string) => `${base(s)}/evidence/${id}`;
export const revisionPath = (s: Scope, id: string) => `${base(s)}/evidence_revisions/${id}`;
export const sourcePath = (s: Scope, id: string) => `${base(s)}/sources/${id}`;
export const jobPath = (s: Scope, id: string) => `${base(s)}/outbox_jobs/${id}`;
const receiptPath = (s: Scope, id: string) => `${base(s)}/upload_receipts/${id}`;
const checksumGuardPath = (s: Scope, sha: string) => `${base(s)}/evidence_by_checksum/${sha}`;
const idemPath = (s: Scope, actor: string, route: string, key: string) =>
  `${base(s)}/idempotency_records/${createHash("sha256").update([actor, route, key].join("\u0000")).digest("hex")}`;
const ratePath = (s: Scope, actor: string, minute: number) =>
  `${base(s)}/rate_limits/${createHash("sha256").update(actor).digest("hex").slice(0, 24)}_${minute}`;
export const quarantineKey = (s: Scope, sha: string) => `quarantine/${s.orgId}/${s.projectId}/${sha}`;

export type ServiceResult<T> =
  | { ok: true; status: number; body: T }
  | { ok: false; status: number; code: "invalid_request" | "conflict" | "payload_too_large" | "unsupported_media_type" | "rate_limited" | "idempotency_key_required"; message: string };

export interface SubmitInput {
  actorId: string;
  idempotencyKey: string | undefined;
  declaredType: string | undefined;
  bytes: Uint8Array;
  meta: SubmitMeta;
  route: string; // e.g. "POST evidence", scopes the idempotency key
}

export interface EvidenceDeps { store: DocStore; blobs: BlobStore; now: () => Date; newId?: () => string; provider: AiProvider; /** Labels exports as synthetic or live; undefined is reported as unspecified. */ synthetic?: boolean }

const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

/**
 * Validates, quarantines and registers one submission. The file is validated by magic bytes and stored in the
 * quarantine prefix; it is not parsed here. Registration (receipt, evidence, source, checksum guard, job, audit,
 * idempotency record) is ONE transaction. Same key + same body replays the original response; same key +
 * different body is 409; the same bytes under a new key add a receipt but no second evidence or job (AT-02/03).
 */
export async function submitEvidence(deps: EvidenceDeps, scope: Scope, input: SubmitInput): Promise<ServiceResult<SubmitResponse>> {
  if (!input.idempotencyKey || !KEY_RE.test(input.idempotencyKey)) {
    return { ok: false, status: 400, code: "idempotency_key_required", message: "Idempotency-Key header (8-128 chars) is required" };
  }
  const check = validateUpload(input.declaredType, input.bytes);
  if (!check.ok) {
    if (check.code === "too_large") return { ok: false, status: 413, code: "payload_too_large", message: "File too large" };
    if (check.code === "empty") return { ok: false, status: 400, code: "invalid_request", message: "Empty submission" };
    return { ok: false, status: 415, code: "unsupported_media_type", message: check.code === "type_mismatch" ? "Content does not match declared type" : "File type not allowed" };
  }
  const sha = sha256Hex(input.bytes);
  const now = deps.now();
  const nowIso = now.toISOString();
  const minute = Math.floor(now.getTime() / 60_000);
  const requestHash = sha256Hex(JSON.stringify([sha, check.mime, input.meta.pseudonym, input.meta.originKind, input.meta.eventTime ?? null, input.meta.reportLanguage ?? null]));
  const newId = deps.newId ?? randomUUID;

  // Blob first (content-addressed per project, so repeating it is harmless). A failed transaction can leave an
  // unreferenced quarantine object; the retention/purge job (later milestone) must sweep those.
  await deps.blobs.put(quarantineKey(scope, sha), input.bytes, check.mime);

  return deps.store.runTx(async (tx: Tx): Promise<ServiceResult<SubmitResponse>> => {
    const idemRef = idemPath(scope, input.actorId, input.route, input.idempotencyKey!);
    const [idem, rate, guard] = await Promise.all([tx.get(idemRef), tx.get(ratePath(scope, input.actorId, minute)), tx.get(checksumGuardPath(scope, sha))]);

    if (idem && typeof idem["expiresAt"] === "number" && idem["expiresAt"] > now.getTime()) {
      if (idem["requestHash"] !== requestHash) return { ok: false, status: 409, code: "conflict", message: "Idempotency-Key reused with a different request" };
      return { ok: true, status: 202, body: idem["response"] as SubmitResponse };
    }
    const count = typeof rate?.["count"] === "number" ? rate["count"] : 0;
    if (count >= RATE_LIMIT_PER_MINUTE) return { ok: false, status: 429, code: "rate_limited", message: "Too many submissions; try again shortly" };

    let response: SubmitResponse;
    const receiptId = newId();
    if (guard && typeof guard["evidenceId"] === "string") {
      const evidenceId = guard["evidenceId"];
      // Another submitter must not learn the ID of evidence they cannot read: return an opaque receipt ID instead.
      const ownDuplicate = guard["submittedBy"] === input.actorId;
      response = ownDuplicate
        ? { evidenceId, jobId: typeof guard["jobId"] === "string" ? guard["jobId"] : null, duplicate: true }
        : { evidenceId: receiptId, jobId: null, duplicate: true };
      tx.set(receiptPath(scope, receiptId), receipt(scope, receiptId, evidenceId, sha, input, nowIso, true));
      await appendAuditEvent(tx, scope, { actorId: input.actorId, action: "evidence.duplicate_receipt", entityId: evidenceId, metadata: { receiptId } }, nowIso);
    } else {
      const evidenceId = newId();
      const sourceId = newId();
      const jobKey = `extract-${evidenceId}`;
      response = { evidenceId, jobId: jobKey, duplicate: false };
      tx.set(sourcePath(scope, sourceId), {
        schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, pseudonym: input.meta.pseudonym,
        originKind: input.meta.originKind, status: "unverified", createdAt: nowIso,
      });
      tx.set(evidencePath(scope, evidenceId), {
        schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, kind: check.mime === "text/plain" ? "text" : "file",
        mime: check.mime, sizeBytes: input.bytes.length, sha256: sha, status: "quarantined", eligibility: "active",
        submittedBy: input.actorId, sourceId, sourcePseudonym: input.meta.pseudonym, eventTime: input.meta.eventTime ?? null, reportLanguage: input.meta.reportLanguage ?? null,
        receivedAt: nowIso, blobKey: quarantineKey(scope, sha), currentRevisionId: null, jobId: jobKey, version: 1,
      });
      tx.set(checksumGuardPath(scope, sha), { schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, evidenceId, jobId: jobKey, submittedBy: input.actorId });
      tx.set(receiptPath(scope, receiptId), receipt(scope, receiptId, evidenceId, sha, input, nowIso, false));
      await enqueueOutboxJob(tx, scope, {
        dedupeKey: jobKey, type: "extract", resourceIds: { evidenceId }, extra: { submittedBy: input.actorId, errorCode: null },
      }, nowIso);
      await appendAuditEvent(tx, scope, { actorId: input.actorId, action: "evidence.submitted", entityId: evidenceId, metadata: { mime: check.mime, sizeBytes: input.bytes.length } }, nowIso);
    }
    tx.set(ratePath(scope, input.actorId, minute), { schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, count: count + 1, expiresAt: (minute + 2) * 60_000 });
    tx.set(idemRef, {
      schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, requestHash, response, expiresAt: now.getTime() + IDEMPOTENCY_TTL_MS,
    });
    return { ok: true, status: 202, body: response };
  });
}

function receipt(scope: Scope, id: string, evidenceId: string, sha: string, input: SubmitInput, nowIso: string, duplicate: boolean) {
  return {
    schemaVersion: 1, orgId: scope.orgId, projectId: scope.projectId, evidenceId, checksum: sha, submittedBy: input.actorId,
    receivedAt: nowIso, duplicate, idempotencyKeyHash: sha256Hex(input.idempotencyKey ?? ""),
  };
}
