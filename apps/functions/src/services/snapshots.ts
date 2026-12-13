import { assertSameScope, canonicalSha256, parseRfc3339, type Scope } from "@evidencegap/domain";
import { evidencePath } from "./evidence.js";
import { loadPlan } from "./plans.js";
import { listRelationships } from "./relationships.js";
import type { DocStore } from "./store.js";

export const MAX_SNAPSHOT_OBSERVATIONS = 2000;

/** Compact observation (Firestore forbids nested arrays, so this is a small map): claim, claim version, evidence, revision, location, event type, event time (ms). */
export interface Obs { c: string; v: number; e: string; r: string; l: string; t: string; m: number }

export interface Manifest {
  planVersionId: string | null;
  planVersion: number | null;
  cutoff: string | null;
  observations: Obs[];
  /** Claims that sit in an unresolved (proposed or accepted, current) possible-contradiction suggestion. */
  conflictedClaimIds: string[];
  truncated: boolean;
}

/**
 * The frozen evidence view for one assessment: reviewer-confirmed observations on the CURRENT text revision of ACTIVE
 * evidence (optionally up to a cutoff), the plan version, and the unresolved contradiction suggestions. Deterministic:
 * the same stored state always produces the same manifest and hash.
 */
export async function buildManifest(store: DocStore, s: Scope, opts: { planVersionId?: string | undefined; cutoff?: string | undefined }): Promise<{ manifest: Manifest; sha256: string }> {
  const plan = await loadPlan(store, s, opts.planVersionId);
  const cutoffMs = opts.cutoff ? parseRfc3339(opts.cutoff) : null;
  const rows = await store.list(`orgs/${s.orgId}/projects/${s.projectId}/claims`, { whereEq: ["state", "accepted"], orderBy: "state", limit: MAX_SNAPSHOT_OBSERVATIONS + 1 });
  const cache = new Map<string, Record<string, unknown> | null>();
  const observations: Obs[] = [];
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
    const ms = parseRfc3339(st.eventTime);
    if (!st.locationCode || !st.eventType || ms === null) continue;
    if (cutoffMs !== null && ms > cutoffMs) continue;
    observations.push({ c: r.id, v: Number(r.data["version"]), e: eid, r: String(r.data["revisionId"]), l: st.locationCode, t: st.eventType, m: ms });
  }
  observations.sort((a, b) => a.c.localeCompare(b.c));
  const truncated = observations.length > MAX_SNAPSHOT_OBSERVATIONS;
  const kept = observations.slice(0, MAX_SNAPSHOT_OBSERVATIONS);

  const rels = await listRelationships(store, s, { kind: "possible_contradiction" });
  const conflicted = new Set<string>();
  for (const r of rels.items) if (r.state !== "rejected" && !r.stale) { conflicted.add(r.leftClaimId); conflicted.add(r.rightClaimId); }

  const manifest: Manifest = {
    planVersionId: plan?.id ?? null, planVersion: plan?.version ?? null, cutoff: opts.cutoff ?? null,
    observations: kept, conflictedClaimIds: [...conflicted].sort(), truncated,
  };
  return { manifest, sha256: canonicalSha256(manifest) };
}

export interface FreshnessInput { snapshotSha256: string; manifest: Manifest; citedRevisionIds: string[]; scopePlanVersionId: string | undefined; cutoff: string | undefined }
export interface Freshness { freshness: "fresh" | "stale" | "invalidated"; reasons: string[] }

/**
 * Freshness is recomputed on every read, never stored, so it cannot go out of date.
 * invalidated: a cited revision no longer backs a current eligible observation (withdrawn, excluded, revised away or no
 *   longer confirmed) — the cited evidence cannot be relied on.
 * stale: anything else relevant changed (new or changed observations, relationship states, a newer active plan).
 * Human decisions stay visible either way; export (M5) requires `fresh`.
 */
export async function computeFreshness(store: DocStore, s: Scope, input: FreshnessInput): Promise<Freshness> {
  const now = await buildManifest(store, s, { planVersionId: input.scopePlanVersionId, cutoff: input.cutoff });
  if (now.sha256 === input.snapshotSha256) return { freshness: "fresh", reasons: [] };
  const currentRevisions = new Set(now.manifest.observations.map((o) => o.r));
  const lost = input.citedRevisionIds.filter((r) => !currentRevisions.has(r));
  if (lost.length > 0) return { freshness: "invalidated", reasons: [`${lost.length} cited source revision(s) no longer back an eligible confirmed observation (withdrawn, excluded, revised or no longer confirmed).`] };
  const reasons: string[] = [];
  if (now.manifest.planVersionId !== input.manifest.planVersionId) reasons.push("A different coverage plan version is now active.");
  const before = new Set(input.manifest.observations.map((o) => `${o.c}:${o.v}`));
  const after = new Set(now.manifest.observations.map((o) => `${o.c}:${o.v}`));
  const added = [...after].filter((x) => !before.has(x)).length;
  const removed = [...before].filter((x) => !after.has(x)).length;
  if (added) reasons.push(`${added} new or changed confirmed observation(s) since this assessment.`);
  if (removed) reasons.push(`${removed} observation(s) no longer eligible (none of them cited).`);
  if (JSON.stringify(now.manifest.conflictedClaimIds) !== JSON.stringify(input.manifest.conflictedClaimIds)) reasons.push("The set of unresolved contradiction suggestions changed.");
  if (reasons.length === 0) reasons.push("Evidence or review state changed since this assessment.");
  return { freshness: "stale", reasons };
}
