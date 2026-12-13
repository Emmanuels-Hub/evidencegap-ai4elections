import { createHash } from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

export interface AuditEventInput {
  sequence: number;
  actorId: string | null;
  action: string;
  entityId: string;
  metadata: Record<string, string | number | boolean | null>;
  at: string; // RFC3339 UTC, server-generated
}

/** Stable JSON: keys sorted at every level, so the hash does not depend on insertion order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const obj = value as Record<string, unknown>;
  return "{" + Object.keys(obj).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

export function computeEventHash(prevHash: string, event: AuditEventInput): string {
  return createHash("sha256").update(prevHash + "\n" + canonicalJson(event)).digest("hex");
}

/** Verifies sequence continuity and hash links. Tamper-evident only; see docs/SECURITY.md limits. */
export function verifyChain(events: Array<AuditEventInput & { prevHash: string; eventHash: string }>): { ok: boolean; brokenAt?: number } {
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    // Hash exactly the fields that were hashed on write; stored documents carry extra scope/version fields.
    const input: AuditEventInput = {
      sequence: e.sequence, actorId: e.actorId, action: e.action, entityId: e.entityId, metadata: e.metadata, at: e.at,
    };
    if (e.sequence !== i + 1 || e.prevHash !== prev || computeEventHash(prev, input) !== e.eventHash) return { ok: false, brokenAt: e.sequence };
    prev = e.eventHash;
  }
  return { ok: true };
}
