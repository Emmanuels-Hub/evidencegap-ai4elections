import type { CoverageResponse } from "@evidencegap/contracts";
import { MIN_STATE_GROUP, assertSameScope, computeCoverage, parseRfc3339, type Observation, type Scope } from "@evidencegap/domain";
import { evidencePath } from "./evidence.js";
import { loadPlan } from "./plans.js";
import type { DocStore } from "./store.js";

const NOTE = "Coverage counts reviewer-confirmed observations in submitted evidence against the expected plan. It does not show that reports are true, independent or free of conflict, and says nothing about places or events outside the plan. Missing reports are unknown, not proof of misconduct.";
const MAX_CLAIMS = 2000;

/**
 * Coverage for the active (or a given) plan version. Eligibility is evaluated NOW, not when a claim was confirmed:
 * an observation counts only if its claim is accepted, belongs to the evidence's CURRENT text revision, and the
 * evidence is still active. Withdrawn, excluded, revised-away and unmapped claims contribute zero.
 */
export async function getCoverage(store: DocStore, s: Scope, opts: { eventType?: string | undefined; planVersionId?: string | undefined } = {}): Promise<CoverageResponse> {
  const plan = await loadPlan(store, s, opts.planVersionId);
  const claims = await store.list(`orgs/${s.orgId}/projects/${s.projectId}/claims`, { whereEq: ["state", "accepted"], orderBy: "state", limit: MAX_CLAIMS });
  const evidenceCache = new Map<string, Record<string, unknown> | null>();
  const observations: Observation[] = [];
  for (const row of claims) {
    try { assertSameScope(s, row.data); } catch { continue; }
    const evidenceId = String(row.data["evidenceId"]);
    if (!evidenceCache.has(evidenceId)) {
      const ev = await store.get(evidencePath(s, evidenceId));
      try { if (ev) assertSameScope(s, ev); evidenceCache.set(evidenceId, ev); } catch { evidenceCache.set(evidenceId, null); }
    }
    const ev = evidenceCache.get(evidenceId);
    if (!ev || ev["eligibility"] !== "active" || ev["currentRevisionId"] !== row.data["revisionId"]) continue;
    const st = row.data["structured"] as { locationCode: string | null; eventType: string | null; eventTime: string | null };
    const ms = parseRfc3339(st.eventTime);
    if (!st.locationCode || !st.eventType || ms === null) continue;
    observations.push({ claimId: row.id, locationCode: st.locationCode, eventType: st.eventType, eventMs: ms });
  }
  const c = computeCoverage(plan?.slots ?? [], observations, opts.eventType ? { eventType: opts.eventType } : {});
  return {
    planVersion: plan?.version ?? null,
    planReason: plan?.reason ?? null,
    eventTypeFilter: opts.eventType ?? null,
    denominatorLabel: c.denominatorLabel,
    applicable: c.applicable,
    received: c.received,
    percent: c.percent,
    notAvailableReason: plan ? c.notAvailableReason : "No coverage plan has been committed",
    missing: c.missing.map((m) => ({ key: m.key, locationCode: m.locationCode, label: m.label, eventType: m.eventType, startsAt: m.startsAt, endsAt: m.endsAt })),
    notApplicable: c.notApplicable,
    locations: c.locations,
    confirmedObservations: c.matchedObservations,
    unmatchedObservations: c.unmatchedObservations,
    byState: c.byState, byStateUnassigned: c.byStateUnassigned, byStateMinGroup: MIN_STATE_GROUP,
    note: NOTE,
  };
}
