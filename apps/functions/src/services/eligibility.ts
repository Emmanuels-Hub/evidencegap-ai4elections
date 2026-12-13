import { assertSameScope, type Scope } from "@evidencegap/domain";
import { evidencePath, type EvidenceDeps } from "./evidence.js";
import { appendAuditEvent } from "./transactional.js";

export type EligibilityResult =
  | { ok: true; body: { evidenceId: string; eligibility: string; version: number } }
  | { ok: false; status: 404 | 409 | 422; code: "not_found" | "conflict" | "unprocessable"; message: string };

type Eligibility = "active" | "excluded" | "withdrawn";
const ALLOWED: Record<string, Eligibility[]> = { active: ["excluded", "withdrawn"], excluded: ["active", "withdrawn"], withdrawn: [] };

/**
 * Reviewer decision to exclude, restore or withdraw evidence, with a mandatory reason. Withdrawal is terminal here.
 * Effects are evaluated at read time: coverage ignores the evidence, relationships citing it become stale, queued
 * jobs are cancelled and in-flight commits abort. Assessments and exports (M4/M5) will be marked stale from the same
 * event. Deletion and purge (deletion_pending/deleted) are not implemented yet.
 */
export async function setEligibility(deps: EvidenceDeps, s: Scope, actor: string, evidenceId: string, input: { eligibility: Eligibility; reason: string; expectedVersion: number }): Promise<EligibilityResult> {
  return deps.store.runTx(async (tx): Promise<EligibilityResult> => {
    const ev = await tx.get(evidencePath(s, evidenceId));
    try { assertSameScope(s, ev); } catch { return { ok: false, status: 404, code: "not_found", message: "Evidence not found" }; }
    if (!ev) return { ok: false, status: 404, code: "not_found", message: "Evidence not found" };
    if (ev["version"] !== input.expectedVersion) return { ok: false, status: 409, code: "conflict", message: "Evidence changed since you loaded it; reload and try again" };
    const from = String(ev["eligibility"]);
    if (!(ALLOWED[from] ?? []).includes(input.eligibility)) {
      return { ok: false, status: 409, code: "conflict", message: from === input.eligibility ? `Evidence is already ${from}` : `Evidence cannot move from ${from} to ${input.eligibility}` };
    }
    const version = Number(ev["version"]) + 1;
    const nowIso = deps.now().toISOString();
    tx.set(evidencePath(s, evidenceId), { ...ev, eligibility: input.eligibility, version, eligibilityReason: input.reason, eligibilityChangedBy: actor, eligibilityChangedAt: nowIso });
    tx.set(`orgs/${s.orgId}/projects/${s.projectId}/evidence_eligibility_events/${evidenceId}_${version}`, {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId, version, from, to: input.eligibility, actor, reason: input.reason, createdAt: nowIso,
    });
    await appendAuditEvent(tx, s, { actorId: actor, action: "evidence.eligibility_changed", entityId: evidenceId, metadata: { from, to: input.eligibility } }, nowIso);
    return { ok: true, body: { evidenceId, eligibility: input.eligibility, version } };
  });
}
