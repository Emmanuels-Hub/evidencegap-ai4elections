import { createHash } from "node:crypto";
import type { Scope } from "@evidencegap/domain";
import type { Tx } from "./transactional.js";

const TTL_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

const path = (s: Scope, actor: string, route: string, key: string) =>
  `orgs/${s.orgId}/projects/${s.projectId}/idempotency_records/${createHash("sha256").update([actor, route, key].join("\u0000")).digest("hex")}`;

export type IdemRead = { kind: "replay"; response: unknown } | { kind: "conflict" } | null;

/** Same actor+route+key with the same request hash replays the stored response; a different hash is a conflict. */
export async function readIdempotency(tx: Tx, s: Scope, actor: string, route: string, key: string, requestHash: string, nowMs: number): Promise<IdemRead> {
  const rec = await tx.get(path(s, actor, route, key));
  if (!rec || typeof rec["expiresAt"] !== "number" || rec["expiresAt"] <= nowMs) return null;
  return rec["requestHash"] === requestHash ? { kind: "replay", response: rec["response"] } : { kind: "conflict" };
}

export function writeIdempotency(tx: Tx, s: Scope, actor: string, route: string, key: string, requestHash: string, response: unknown, nowMs: number): void {
  tx.set(path(s, actor, route, key), {
    schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, requestHash, response, expiresAt: nowMs + TTL_MS,
  });
}
