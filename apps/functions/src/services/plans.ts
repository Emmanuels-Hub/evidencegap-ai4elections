import { randomUUID } from "node:crypto";
import type { PlanCommitResponse, PlanPreviewResponse } from "@evidencegap/contracts";
import { MAX_SLOTS, parsePlanCsv, sha256Hex, validatePlan, type PlanError, type PlanSlot, type Scope } from "@evidencegap/domain";
import type { DocStore } from "./store.js";
import { IDEMPOTENCY_KEY_RE, readIdempotency, writeIdempotency } from "./idempotency.js";
import { appendAuditEvent } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const planMetaPath = (s: Scope) => `${base(s)}/meta/plan`;
export const planVersionPath = (s: Scope, id: string) => `${base(s)}/plan_versions/${id}`;
export const slotPath = (s: Scope, planVersionId: string, key: string) => `${base(s)}/expected_slots/${planVersionId}_${key}`;
const slotCollection = (s: Scope) => `${base(s)}/expected_slots`;

export type PlanBody = { slots: unknown[] } | { csv: string };
export interface PlanDeps { store: DocStore; now: () => Date; newId?: () => string }

const counts = (slots: PlanSlot[]) => ({ total: slots.length, applicable: slots.filter((s) => s.applicable).length, notApplicable: slots.filter((s) => !s.applicable).length });

/** Parse and validate a plan body (JSON rows or CSV text). Pure: nothing is stored. */
export function previewPlan(body: PlanBody): PlanPreviewResponse & { slots: PlanSlot[] } {
  let rows: unknown[];
  const errors: PlanError[] = [];
  if ("csv" in body) {
    const p = parsePlanCsv(body.csv);
    errors.push(...p.errors);
    rows = p.rows;
  } else rows = body.slots;
  const v = validatePlan(rows);
  errors.push(...v.errors);
  return { valid: errors.length === 0, errors, counts: counts(v.slots), slots: v.slots };
}

export type PlanResult<T> = { ok: true; status: number; body: T } | { ok: false; status: 400 | 409 | 422; code: "idempotency_key_required" | "conflict" | "unprocessable"; message: string; errors?: PlanError[] };

/** Loads one plan version (the active one by default). Slots are read fresh; plan versions are immutable. */
export async function loadPlan(store: DocStore, s: Scope, planVersionId?: string) {
  const meta = await store.get(planMetaPath(s));
  const id = planVersionId ?? (typeof meta?.["activePlanVersionId"] === "string" ? meta["activePlanVersionId"] : null);
  if (!id) return null;
  const plan = await store.get(planVersionPath(s, id));
  if (!plan) return null;
  const rows = await store.list(slotCollection(s), { whereEq: ["planVersionId", id], orderBy: "planVersionId", limit: MAX_SLOTS + 1 });
  const slots = rows.map((r) => r.data as unknown as PlanSlot & { planVersionId: string }).sort((a, b) => a.locationCode.localeCompare(b.locationCode) || a.eventType.localeCompare(b.eventType) || a.startMs - b.startMs);
  return { id, version: Number(plan["version"]), reason: String(plan["reason"] ?? ""), slots: slots as PlanSlot[] };
}

const SLOT_CHUNK = 200; // well inside Firestore's 500-write transaction limit

/**
 * Slots go in first, in chunks, under a version id nobody points at yet. The plan document and the active-plan pointer are
 * written afterwards in ONE small transaction, so readers either see the whole new version or none of it. A failure before that
 * point leaves unreferenced slot documents (harmless; loadPlan only reads slots of a version whose plan document exists).
 */
async function writeSlots(store: DocStore, s: Scope, id: string, slots: PlanSlot[]): Promise<void> {
  for (let i = 0; i < slots.length; i += SLOT_CHUNK) {
    const part = slots.slice(i, i + SLOT_CHUNK);
    await store.runTx(async (tx) => {
      for (const slot of part) tx.set(slotPath(s, id, slot.key), { ...slot, schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, planVersionId: id });
    });
  }
}

function writePlan(tx: { set(p: string, d: Record<string, unknown>): void }, s: Scope, id: string, version: number, reason: string, actor: string, slots: PlanSlot[], nowIso: string, supersedes: string | null) {
  tx.set(planVersionPath(s, id), {
    schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, version, reason, createdBy: actor, createdAt: nowIso, supersedes,
    slotCount: slots.length, applicableCount: slots.filter((x) => x.applicable).length,
  });
  tx.set(planMetaPath(s), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, activePlanVersionId: id, version });
}

/** Commit a validated plan as a NEW immutable version and make it active. Older versions and their slots are never edited. */
export async function commitPlan(deps: PlanDeps, s: Scope, actor: string, body: PlanBody, reason: string, idempotencyKey: string | undefined): Promise<PlanResult<PlanCommitResponse>> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return { ok: false, status: 400, code: "idempotency_key_required", message: "Idempotency-Key header (8-128 chars) is required" };
  const p = previewPlan(body);
  if (!p.valid) return { ok: false, status: 422, code: "unprocessable", message: "Plan has validation errors", errors: p.errors };
  const now = deps.now();
  const nowIso = now.toISOString();
  const hash = sha256Hex(JSON.stringify([p.slots.map((x) => x.key + (x.applicable ? "" : "!" + x.exclusionReason)).sort(), reason]));
  const id = (deps.newId ?? randomUUID)();
  await writeSlots(deps.store, s, id, p.slots);
  return deps.store.runTx(async (tx): Promise<PlanResult<PlanCommitResponse>> => {
    const idem = await readIdempotency(tx, s, actor, "POST plans", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return { ok: false, status: 409, code: "conflict", message: "Idempotency-Key reused with a different plan" };
    if (idem?.kind === "replay") return { ok: true, status: 201, body: idem.response as PlanCommitResponse };
    const meta = await tx.get(planMetaPath(s));
    const version = (typeof meta?.["version"] === "number" ? meta["version"] : 0) + 1;
    const supersedes = typeof meta?.["activePlanVersionId"] === "string" ? meta["activePlanVersionId"] : null;
    writePlan(tx, s, id, version, reason, actor, p.slots, nowIso, supersedes);
    const response: PlanCommitResponse = { planVersionId: id, version, counts: p.counts };
    await appendAuditEvent(tx, s, { actorId: actor, action: "plan.committed", entityId: id, metadata: { version, slots: p.slots.length, applicable: p.counts.applicable } }, nowIso);
    writeIdempotency(tx, s, actor, "POST plans", idempotencyKey, hash, response, now.getTime());
    return { ok: true, status: 201, body: response };
  });
}

/**
 * Mark slots not applicable. Creates a NEW plan version (the prior version, and any snapshot built on it, is left
 * untouched) with a mandatory reason; missing slots are never silently removed (docs/DOMAIN.md).
 */
export async function excludeSlots(deps: PlanDeps, s: Scope, actor: string, slotKeys: string[], reason: string, idempotencyKey: string | undefined): Promise<PlanResult<PlanCommitResponse>> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return { ok: false, status: 400, code: "idempotency_key_required", message: "Idempotency-Key header (8-128 chars) is required" };
  const active = await loadPlan(deps.store, s);
  if (!active) return { ok: false, status: 422, code: "unprocessable", message: "No active plan to amend" };
  const keys = new Set(slotKeys);
  const known = new Set(active.slots.map((x) => x.key));
  const unknown = [...keys].filter((k) => !known.has(k));
  if (unknown.length) return { ok: false, status: 422, code: "unprocessable", message: `Unknown slot keys: ${unknown.length}` };
  const slots = active.slots.map((x) => (keys.has(x.key) ? { ...x, applicable: false, exclusionReason: reason } : x));
  const now = deps.now();
  const nowIso = now.toISOString();
  const hash = sha256Hex(JSON.stringify([active.id, [...keys].sort(), reason]));
  const id = (deps.newId ?? randomUUID)();
  await writeSlots(deps.store, s, id, slots);
  return deps.store.runTx(async (tx): Promise<PlanResult<PlanCommitResponse>> => {
    const idem = await readIdempotency(tx, s, actor, "POST plans/exclusions", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return { ok: false, status: 409, code: "conflict", message: "Idempotency-Key reused with a different request" };
    if (idem?.kind === "replay") return { ok: true, status: 201, body: idem.response as PlanCommitResponse };
    const meta = await tx.get(planMetaPath(s));
    // Optimistic check: the plan we amended must still be the active one.
    if (meta?.["activePlanVersionId"] !== active.id) return { ok: false, status: 409, code: "conflict", message: "The active plan changed; reload and try again" };
    const version = Number(meta["version"]) + 1;
    writePlan(tx, s, id, version, reason, actor, slots, nowIso, active.id);
    const response: PlanCommitResponse = { planVersionId: id, version, counts: counts(slots) };
    await appendAuditEvent(tx, s, { actorId: actor, action: "plan.slots_excluded", entityId: id, metadata: { version, excluded: keys.size } }, nowIso);
    writeIdempotency(tx, s, actor, "POST plans/exclusions", idempotencyKey, hash, response, now.getTime());
    return { ok: true, status: 201, body: response };
  });
}
