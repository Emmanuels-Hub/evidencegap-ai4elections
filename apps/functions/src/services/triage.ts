import { TRIAGE_CATEGORIES, TriageOutputSchema, type Triage, type TriageCategory, type TriageListResponse } from "@evidencegap/contracts";
import { assertSameScope, detectPersonalData, suppressSmallCounts, type Scope } from "@evidencegap/domain";
import { InvalidProviderOutputError, ProviderNotConfiguredError } from "../providers/types.js";
import { evidencePath, jobPath, revisionPath, type EvidenceDeps } from "./evidence.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";
import type { DocStore } from "./store.js";
import { appendAuditEvent, enqueueOutboxJob, type Tx } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const triagePath = (s: Scope, evidenceId: string) => `${base(s)}/triage/${evidenceId}`;
export const triageRevisionPath = (s: Scope, evidenceId: string, version: number) => `${base(s)}/triage_revisions/${evidenceId}_${version}`;
export const triageJobKey = (revisionId: string) => `triage-${revisionId}`;
/** Counts below this are hidden in the summary (small-number suppression). */
export const MIN_GROUP_SIZE = 5;
const EXCERPT_CHARS = 280;

export function enqueueTriageJob(tx: Tx, s: Scope, evidenceId: string, revisionId: string, submittedBy: string, nowIso: string) {
  return enqueueOutboxJob(tx, s, {
    dedupeKey: triageJobKey(revisionId), type: "triage_incident", resourceIds: { evidenceId, revisionId }, extra: { submittedBy, errorCode: null },
  }, nowIso);
}

/**
 * Worker: asks the provider to SUGGEST a category and severity for one revision. The suggestion is stored as `proposed` and
 * counts for nothing until a person decides. Output that fails the strict schema is rejected as a whole (fail closed).
 */
export async function processTriageJob(deps: EvidenceDeps, s: Scope, jobKey: string): Promise<JobOutcome> {
  const claim = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(s, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "triage_incident") return null;
    try { assertSameScope(s, job); } catch { return null; }
    const ids = job["resourceIds"] as Record<string, string> | undefined;
    const evidenceId = ids?.["evidenceId"], revisionId = ids?.["revisionId"];
    if (!evidenceId || !revisionId) return null;
    const ev = await tx.get(evidencePath(s, evidenceId));
    const cancel = (code: string) => { tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: code }); return "cancelled" as const; };
    if (!ev) return cancel("evidence_missing");
    try { assertSameScope(s, ev); } catch { return cancel("scope_mismatch"); }
    if (ev["eligibility"] !== "active") return cancel("not_eligible");
    if (ev["currentRevisionId"] !== revisionId) return cancel("superseded");
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(s, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    return { evidenceId, revisionId, attempt, language: typeof ev["reportLanguage"] === "string" ? ev["reportLanguage"] : undefined };
  });
  if (claim === null) return "noop";
  if (claim === "cancelled") return "cancelled";

  let text = "";
  let out: ReturnType<typeof TriageOutputSchema.parse> | null = null;
  let failure: { code: string; retryable: boolean } | null = null;
  try {
    const rev = await deps.store.get(revisionPath(s, claim.revisionId));
    if (!rev) failure = { code: "revision_missing", retryable: false };
    else {
      assertSameScope(s, rev);
      text = String(rev["text"]);
      const parsed = TriageOutputSchema.safeParse(await deps.provider.triageIncident({ text, language: claim.language }));
      if (!parsed.success || parsed.data.providerMode !== deps.provider.mode) throw new InvalidProviderOutputError("triage output failed validation");
      out = parsed.data;
    }
  } catch (e) {
    if (e instanceof ProviderNotConfiguredError) failure = { code: "provider_not_configured", retryable: false };
    else if (e instanceof InvalidProviderOutputError) failure = { code: "invalid_provider_output", retryable: false };
    else failure = { code: "provider_error", retryable: true };
  }

  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(s, jobKey));
    const ev = await tx.get(evidencePath(s, claim.evidenceId));
    const nowIso = deps.now().toISOString();
    if (!job || !ev || job["status"] !== "running" || job["attempts"] !== claim.attempt || ev["eligibility"] !== "active" || ev["currentRevisionId"] !== claim.revisionId) return "aborted";
    if (out) {
      const prev = await tx.get(triagePath(s, claim.evidenceId));
      const version = prev ? Number(prev["version"]) + 1 : 1;
      const suggestion = { category: out.category, severity: out.severity, rationale: out.rationale, providerMode: out.providerMode, model: out.model, promptVersion: out.promptVersion };
      tx.set(triagePath(s, claim.evidenceId), {
        schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId: claim.evidenceId, revisionId: claim.revisionId, version, state: "proposed",
        suggestion, final: null, reason: null, decidedBy: null, personalData: detectPersonalData(text), excerpt: text.slice(0, EXCERPT_CHARS), createdAt: nowIso,
      });
      tx.set(triageRevisionPath(s, claim.evidenceId, version), {
        schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId: claim.evidenceId, version, state: "proposed", suggestion, actor: `system:${out.providerMode}`, reason: null, createdAt: nowIso,
      });
      tx.set(jobPath(s, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: nowIso, providerMode: out.providerMode });
      await appendAuditEvent(tx, s, { actorId: null, action: "triage.proposed", entityId: claim.evidenceId, metadata: { providerMode: out.providerMode, promptVersion: out.promptVersion } }, nowIso);
      return "succeeded";
    }
    const f = failure ?? { code: "unknown", retryable: false };
    if (f.retryable && claim.attempt < MAX_ATTEMPTS) { tx.set(jobPath(s, jobKey), { ...job, status: "queued", errorCode: f.code }); return "requeued"; }
    tx.set(jobPath(s, jobKey), { ...job, status: "failed", errorCode: f.code, finishedAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: null, action: "triage.failed", entityId: claim.evidenceId, metadata: { errorCode: f.code } }, nowIso);
    return "failed";
  });
}

const toTriage = (d: Record<string, unknown>): Triage => ({
  evidenceId: String(d["evidenceId"]), version: Number(d["version"]), state: d["state"] as Triage["state"],
  suggestion: d["suggestion"] as Triage["suggestion"], final: (d["final"] as Triage["final"]) ?? null,
  reason: (d["reason"] as string | null) ?? null, decidedBy: (d["decidedBy"] as string | null) ?? null,
  personalData: d["personalData"] as Triage["personalData"], excerpt: String(d["excerpt"] ?? ""),
});

/** Summary of HUMAN-decided triage only (AI suggestions are not counted), with small counts hidden. */
export function summarise(items: Triage[]): TriageListResponse["summary"] {
  const decided = items.filter((t) => (t.state === "confirmed" || t.state === "changed") && t.final);
  const raw = TRIAGE_CATEGORIES.map((category) => {
    const row: Record<string, number> = { total: 0, s0: 0, s1: 0, s2: 0, s3: 0, s4: 0 };
    for (const t of decided) if (t.final!.category === category) { row["total"]!++; row[`s${t.final!.severity}`]!++; }
    return row;
  });
  const hidden = suppressSmallCounts(raw, MIN_GROUP_SIZE);
  return {
    minGroupSize: MIN_GROUP_SIZE,
    rows: TRIAGE_CATEGORIES.map((category, i) => ({ category, total: hidden[i]!["total"] ?? null, bySeverity: [0, 1, 2, 3, 4].map((n) => hidden[i]![`s${n}`] ?? null) })),
    note: `Counts of person-confirmed triage only. A count below ${MIN_GROUP_SIZE} is hidden so that small groups cannot be singled out; AI suggestions are not counted.`,
  };
}

/** Triage items for the project (analyst+). Items whose evidence is no longer active are left out. */
export async function listTriage(store: DocStore, s: Scope): Promise<TriageListResponse> {
  const rows = await store.list(`${base(s)}/triage`, { orderBy: "evidenceId", limit: 500 });
  const items: Triage[] = [];
  for (const r of rows) {
    try { assertSameScope(s, r.data); } catch { continue; }
    const ev = await store.get(evidencePath(s, String(r.data["evidenceId"])));
    if (!ev || ev["eligibility"] !== "active") continue;
    items.push(toTriage(r.data));
  }
  return { items, summary: summarise(items) };
}

export type TriageReviewInput = { decision: "confirmed" | "changed" | "rejected"; category?: TriageCategory | undefined; severity?: number | undefined; reason?: string | undefined; expectedVersion: number };
export type TriageResult<T> = { ok: true; body: T } | { ok: false; status: 404 | 409 | 422; code: "not_found" | "conflict" | "unprocessable"; message: string };

/** Human decision (reviewer+). Appends an immutable revision; a stale expectedVersion is a 409. */
export async function reviewTriage(deps: EvidenceDeps, s: Scope, actor: string, evidenceId: string, input: TriageReviewInput): Promise<TriageResult<Triage>> {
  return deps.store.runTx(async (tx): Promise<TriageResult<Triage>> => {
    const t = await tx.get(triagePath(s, evidenceId));
    if (!t) return { ok: false, status: 404, code: "not_found", message: "Triage item not found" };
    try { assertSameScope(s, t); } catch { return { ok: false, status: 404, code: "not_found", message: "Triage item not found" }; }
    if (t["version"] !== input.expectedVersion) return { ok: false, status: 409, code: "conflict", message: "This item changed since you loaded it; reload and review again" };
    const ev = await tx.get(evidencePath(s, evidenceId));
    if (!ev || ev["eligibility"] !== "active") return { ok: false, status: 409, code: "conflict", message: "The evidence is no longer active" };
    const sug = t["suggestion"] as Triage["suggestion"];
    const reason = input.reason?.trim() ?? "";
    let final: Triage["final"] = null;
    if (input.decision === "confirmed") final = { category: sug.category, severity: sug.severity };
    else if (input.decision === "changed") {
      if (input.category === undefined && input.severity === undefined) return { ok: false, status: 422, code: "unprocessable", message: "Choose a category or severity to change" };
      if (!reason) return { ok: false, status: 422, code: "unprocessable", message: "A reason is required when you change the suggestion" };
      final = { category: input.category ?? sug.category, severity: input.severity ?? sug.severity };
    } else if (!reason) return { ok: false, status: 422, code: "unprocessable", message: "A reason is required to reject a suggestion" };
    const version = Number(t["version"]) + 1;
    const nowIso = deps.now().toISOString();
    const updated = { ...t, state: input.decision, version, final, reason: reason || null, decidedBy: actor, decidedAt: nowIso };
    tx.set(triagePath(s, evidenceId), updated);
    tx.set(triageRevisionPath(s, evidenceId, version), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, evidenceId, version, state: input.decision, suggestion: sug, final, actor, reason: reason || null, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "triage.reviewed", entityId: evidenceId, metadata: { decision: input.decision, version } }, nowIso);
    return { ok: true, body: toTriage(updated) };
  });
}
