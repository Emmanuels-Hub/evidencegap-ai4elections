import { createHash } from "node:crypto";
import type { Relationship, RelationshipListResponse } from "@evidencegap/contracts";
import { assertSameScope, generateCandidates, parseRfc3339, type ClaimFacts, type Scope } from "@evidencegap/domain";
import { claimPath } from "./claims.js";
import { evidencePath, jobPath, type EvidenceDeps } from "./evidence.js";
import { IDEMPOTENCY_KEY_RE, readIdempotency, writeIdempotency } from "./idempotency.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";
import { loadPlan } from "./plans.js";
import type { DocStore } from "./store.js";
import { appendAuditEvent, enqueueOutboxJob, type Tx } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const relationshipPath = (s: Scope, id: string) => `${base(s)}/relationships/${id}`;
const relationshipRevisionPath = (s: Scope, id: string, v: number) => `${base(s)}/relationship_revisions/${id}_${v}`;
const MAX_CLAIMS = 500;
export const NOTE = "Relationships are suggestions for human review. Similar wording or agreeing times do not show common origin, independence, truth or falsehood, and accepting one never changes that.";

/** POST relationships/analyse (analyst+): queue a deterministic analysis run. Idempotency-Key required. */
export async function requestAnalysis(deps: EvidenceDeps, s: Scope, actor: string, idempotencyKey: string | undefined):
  Promise<{ ok: true; status: 202; body: { jobId: string } } | { ok: false; status: 400 | 409; code: "idempotency_key_required" | "conflict"; message: string }> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return { ok: false, status: 400, code: "idempotency_key_required", message: "Idempotency-Key header (8-128 chars) is required" };
  const now = deps.now();
  const jobKey = "analyse-" + createHash("sha256").update(actor + "|" + idempotencyKey).digest("hex").slice(0, 32);
  const hash = "analyse";
  return deps.store.runTx(async (tx) => {
    const idem = await readIdempotency(tx, s, actor, "POST relationships/analyse", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "replay") return { ok: true as const, status: 202 as const, body: idem.response as { jobId: string } };
    const nowIso = now.toISOString();
    await enqueueOutboxJob(tx, s, { dedupeKey: jobKey, type: "analyse_relationships", resourceIds: {}, extra: { submittedBy: actor, errorCode: null } }, nowIso);
    const response = { jobId: jobKey };
    await appendAuditEvent(tx, s, { actorId: actor, action: "relationships.analysis_requested", entityId: jobKey }, nowIso);
    writeIdempotency(tx, s, actor, "POST relationships/analyse", idempotencyKey, hash, response, now.getTime());
    return { ok: true as const, status: 202 as const, body: response };
  });
}

/** Loads claims that may be related: proposed or accepted, on the current revision of ACTIVE evidence. */
async function loadEligibleClaims(store: DocStore, s: Scope): Promise<{ facts: ClaimFacts[]; truncated: boolean }> {
  const rows = [
    ...(await store.list(`${base(s)}/claims`, { whereEq: ["state", "accepted"], orderBy: "state", limit: MAX_CLAIMS })),
    ...(await store.list(`${base(s)}/claims`, { whereEq: ["state", "proposed"], orderBy: "state", limit: MAX_CLAIMS })),
  ];
  const cache = new Map<string, Record<string, unknown> | null>();
  const facts: ClaimFacts[] = [];
  for (const r of rows) {
    try { assertSameScope(s, r.data); } catch { continue; }
    const eid = String(r.data["evidenceId"]);
    if (!cache.has(eid)) {
      const ev = await store.get(evidencePath(s, eid));
      try { if (ev) assertSameScope(s, ev); cache.set(eid, ev); } catch { cache.set(eid, null); }
    }
    const ev = cache.get(eid);
    if (!ev || ev["eligibility"] !== "active" || ev["currentRevisionId"] !== r.data["revisionId"]) continue;
    const st = r.data["structured"] as { locationCode: string | null; eventType: string | null; eventTime: string | null };
    facts.push({
      claimId: r.id, evidenceId: eid, state: r.data["state"] as "proposed" | "accepted", quote: String(r.data["quote"]),
      locationCode: st.locationCode, eventType: st.eventType, eventMs: parseRfc3339(st.eventTime),
    });
  }
  return { facts: facts.slice(0, MAX_CLAIMS), truncated: rows.length >= MAX_CLAIMS };
}

/**
 * Worker for `analyse_relationships`. Deterministic rules only (no model). Existing relationships, including ones a
 * human has already decided, are never overwritten: ids are deterministic and creation is skipped when present.
 */
export async function processAnalyseJob(deps: EvidenceDeps, s: Scope, jobKey: string): Promise<JobOutcome> {
  const claimed = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(s, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "analyse_relationships") return null;
    try { assertSameScope(s, job); } catch { return null; }
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(s, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    return { attempt };
  });
  if (!claimed) return "noop";

  let result: { candidates: ReturnType<typeof generateCandidates>["candidates"]; truncated: boolean; facts: ClaimFacts[] } | null = null;
  let failed = false;
  try {
    const { facts, truncated: capped } = await loadEligibleClaims(deps.store, s);
    const plan = await loadPlan(deps.store, s);
    const g = generateCandidates(facts, plan?.slots ?? []);
    result = { ...g, truncated: g.truncated || capped, facts };
  } catch { failed = true; }

  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(s, jobKey));
    const nowIso = deps.now().toISOString();
    if (!job || job["status"] !== "running" || job["attempts"] !== claimed.attempt) return "aborted";
    if (failed || !result) {
      if (claimed.attempt < MAX_ATTEMPTS) { tx.set(jobPath(s, jobKey), { ...job, status: "queued", errorCode: "analysis_error" }); return "requeued"; }
      tx.set(jobPath(s, jobKey), { ...job, status: "failed", errorCode: "analysis_error", finishedAt: nowIso });
      await appendAuditEvent(tx, s, { actorId: null, action: "relationships.analysis_failed", entityId: jobKey }, nowIso);
      return "failed";
    }
    const byId = new Map(result.facts.map((f) => [f.claimId, f]));
    let created = 0;
    for (const c of result.candidates) {
      if (await tx.get(relationshipPath(s, c.id))) continue;
      const l = byId.get(c.leftClaimId)!, r = byId.get(c.rightClaimId)!;
      tx.set(relationshipPath(s, c.id), {
        schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, kind: c.kind, state: "proposed", version: 1,
        leftClaimId: c.leftClaimId, rightClaimId: c.rightClaimId, leftEvidenceId: l.evidenceId, rightEvidenceId: r.evidenceId,
        leftQuote: l.quote, rightQuote: r.quote, reason: c.reason, similarity: c.similarity === null ? null : Math.round(c.similarity * 100) / 100,
        proposedByRun: jobKey, decidedBy: null, decisionReason: null, createdAt: nowIso,
      });
      created++;
    }
    tx.set(jobPath(s, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: nowIso, created, considered: result.facts.length, truncated: result.truncated });
    await appendAuditEvent(tx, s, { actorId: null, action: "relationships.suggested", entityId: jobKey, metadata: { created, considered: result.facts.length, truncated: result.truncated } }, nowIso);
    return "succeeded";
  });
}

/** Is a cited claim still a live, eligible basis for a suggestion? */
async function claimIsCurrent(store: DocStore, s: Scope, claimId: string, cache: Map<string, boolean>): Promise<boolean> {
  const hit = cache.get(claimId);
  if (hit !== undefined) return hit;
  let ok = false;
  const c = await store.get(claimPath(s, claimId));
  if (c && (c["state"] === "proposed" || c["state"] === "accepted")) {
    const ev = await store.get(evidencePath(s, String(c["evidenceId"])));
    ok = !!ev && ev["eligibility"] === "active" && ev["currentRevisionId"] === c["revisionId"];
  }
  cache.set(claimId, ok);
  return ok;
}

const toRelationship = (id: string, d: Record<string, unknown>, stale: boolean): Relationship => ({
  id, kind: d["kind"] as Relationship["kind"], state: d["state"] as Relationship["state"], version: Number(d["version"]),
  leftClaimId: String(d["leftClaimId"]), rightClaimId: String(d["rightClaimId"]), leftEvidenceId: String(d["leftEvidenceId"]), rightEvidenceId: String(d["rightEvidenceId"]),
  leftQuote: String(d["leftQuote"]), rightQuote: String(d["rightQuote"]), reason: String(d["reason"]),
  similarity: typeof d["similarity"] === "number" ? d["similarity"] : null, stale, independence: "not_established",
  decidedBy: (d["decidedBy"] as string | null) ?? null, decisionReason: (d["decisionReason"] as string | null) ?? null,
});

export async function listRelationships(store: DocStore, s: Scope, f: { kind?: string | undefined; state?: string | undefined } = {}): Promise<RelationshipListResponse> {
  const rows = await store.list(`${base(s)}/relationships`, { orderBy: "createdAt", limit: 300 });
  const cache = new Map<string, boolean>();
  const items: Relationship[] = [];
  for (const r of rows) {
    try { assertSameScope(s, r.data); } catch { continue; }
    if (f.kind && r.data["kind"] !== f.kind) continue;
    if (f.state && r.data["state"] !== f.state) continue;
    const stale = !(await claimIsCurrent(store, s, String(r.data["leftClaimId"]), cache)) || !(await claimIsCurrent(store, s, String(r.data["rightClaimId"]), cache));
    items.push(toRelationship(r.id, r.data, stale));
  }
  return { items, note: NOTE };
}

export type ReviewResult = { ok: true; body: Relationship } | { ok: false; status: 404 | 409 | 422; code: "not_found" | "conflict" | "unprocessable"; message: string };

/**
 * Human decision on a suggestion. Accepting means "this suggestion is a fair description for review purposes": it never
 * certifies independence, origin or truth. A possible contradiction that is accepted stays an unresolved conflict.
 */
export async function reviewRelationship(deps: EvidenceDeps, s: Scope, actor: string, id: string, input: { decision: "accepted" | "rejected"; reason?: string | undefined; expectedVersion: number }): Promise<ReviewResult> {
  const cache = new Map<string, boolean>();
  return deps.store.runTx(async (tx: Tx): Promise<ReviewResult> => {
    const r = await tx.get(relationshipPath(s, id));
    if (!r) return { ok: false, status: 404, code: "not_found", message: "Relationship not found" };
    try { assertSameScope(s, r); } catch { return { ok: false, status: 404, code: "not_found", message: "Relationship not found" }; }
    if (r["version"] !== input.expectedVersion) return { ok: false, status: 409, code: "conflict", message: "Relationship changed since you loaded it; reload and review again" };
    // Staleness is read through the live store (not the transaction): decisions on stale suggestions are refused.
    const stale = !(await claimIsCurrent(deps.store, s, String(r["leftClaimId"]), cache)) || !(await claimIsCurrent(deps.store, s, String(r["rightClaimId"]), cache));
    if (stale) return { ok: false, status: 409, code: "conflict", message: "A cited claim was superseded or its evidence is no longer active" };
    const reason = input.reason?.trim() ?? "";
    if (input.decision === "rejected" && !reason) return { ok: false, status: 422, code: "unprocessable", message: "A reason is required to reject a suggestion" };
    const version = Number(r["version"]) + 1;
    const nowIso = deps.now().toISOString();
    const updated = { ...r, state: input.decision, version, decidedBy: actor, decisionReason: reason || null, decidedAt: nowIso };
    tx.set(relationshipPath(s, id), updated);
    tx.set(relationshipRevisionPath(s, id, version), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, relationshipId: id, version, state: input.decision, actor, reason: reason || null, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "relationship.reviewed", entityId: id, metadata: { decision: input.decision, kind: String(r["kind"]), version } }, nowIso);
    return { ok: true, body: toRelationship(id, updated, false) };
  });
}
