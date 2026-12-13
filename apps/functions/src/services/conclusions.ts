import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  AssessOutputSchema, LabelSchema, SplitOutputSchema,
  type Assessment, type AssessmentClaim, type Conclusion, type ConclusionScope, type CitationValue, type LabelValue,
} from "@evidencegap/contracts";
import {
  assertSameScope, evaluateScope, finalizeLabel, reviewerLabelAllowed, sha256Hex, spanMatchesQuote,
  type AtomScope, type Scope, type ScopedObservation, type ScopeFacts,
} from "@evidencegap/domain";
import { InvalidProviderOutputError, ProviderNotConfiguredError, type Excerpt } from "../providers/types.js";
import { claimPath } from "./claims.js";
import { jobPath, revisionPath, type EvidenceDeps } from "./evidence.js";
import { IDEMPOTENCY_KEY_RE, readIdempotency, writeIdempotency } from "./idempotency.js";
import { MAX_ATTEMPTS, type JobOutcome } from "./jobTypes.js";
import { loadPlan, planVersionPath } from "./plans.js";
import { buildManifest, computeFreshness, type Manifest } from "./snapshots.js";
import type { DocStore } from "./store.js";
import { appendAuditEvent, enqueueOutboxJob } from "./transactional.js";

const base = (s: Scope) => `orgs/${s.orgId}/projects/${s.projectId}`;
export const conclusionPath = (s: Scope, id: string) => `${base(s)}/conclusions/${id}`;
const conclusionVersionPath = (s: Scope, id: string, v: number) => `${base(s)}/conclusion_versions/${id}_${v}`;
const snapshotPath = (s: Scope, id: string) => `${base(s)}/snapshots/${id}`;
export const assessmentPath = (s: Scope, id: string) => `${base(s)}/assessments/${id}`;
const decisionPath = (s: Scope, id: string, v: number) => `${base(s)}/review_decisions/${id}_${v}`;

export const NOTICE = "Labels describe the submitted evidence only and are suggestions until a reviewer decides. \"Supported\" means supported by the submitted evidence, not independently verified. Missing reports are unknown, not proof of misconduct.";
const CALL_TIMEOUT_MS = 60_000;

export type CErr = { ok: false; status: 400 | 404 | 409 | 422; code: "idempotency_key_required" | "not_found" | "conflict" | "unprocessable"; message: string };
const fail = (status: CErr["status"], code: CErr["code"], message: string): CErr => ({ ok: false, status, code, message });

/* ------------------------------------------------------------------ conclusions */

const toConclusion = (id: string, d: Record<string, unknown>): Conclusion => ({
  id, title: String(d["title"]), draftText: String(d["draftText"]), scope: d["scope"] as ConclusionScope, version: Number(d["version"]),
  createdBy: String(d["createdBy"]), createdAt: String(d["createdAt"]), latestAssessmentId: (d["latestAssessmentId"] as string | null) ?? null,
});

async function planExists(store: DocStore, s: Scope, planVersionId: string | undefined): Promise<boolean> {
  if (!planVersionId) return true;
  const p = await store.get(planVersionPath(s, planVersionId));
  try { assertSameScope(s, p); return true; } catch { return false; }
}

export async function createConclusion(deps: EvidenceDeps, s: Scope, actor: string, input: { title: string; draftText: string; scope: ConclusionScope }, idempotencyKey: string | undefined): Promise<{ ok: true; status: 201; body: Conclusion } | CErr> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return fail(400, "idempotency_key_required", "Idempotency-Key header (8-128 chars) is required");
  if (!(await planExists(deps.store, s, input.scope.planVersionId))) return fail(422, "unprocessable", "The plan version was not found in this project");
  const now = deps.now();
  const nowIso = now.toISOString();
  const id = (deps.newId ?? randomUUID)();
  const hash = sha256Hex(JSON.stringify([input.title, input.draftText, input.scope]));
  const r = await deps.store.runTx(async (tx): Promise<{ doc: Record<string, unknown>; id: string } | CErr | { replay: string }> => {
    const idem = await readIdempotency(tx, s, actor, "POST conclusions", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return fail(409, "conflict", "Idempotency-Key reused with a different request");
    if (idem?.kind === "replay") return { replay: String((idem.response as { conclusionId: string }).conclusionId) };
    const doc = { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, title: input.title, draftText: input.draftText, scope: input.scope, version: 1, createdBy: actor, createdAt: nowIso, latestAssessmentId: null };
    tx.set(conclusionPath(s, id), doc);
    tx.set(conclusionVersionPath(s, id, 1), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, conclusionId: id, version: 1, title: input.title, draftText: input.draftText, scope: input.scope, actor, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "conclusion.created", entityId: id }, nowIso);
    writeIdempotency(tx, s, actor, "POST conclusions", idempotencyKey, hash, { conclusionId: id }, now.getTime());
    return { doc, id };
  });
  if ("replay" in r) { const d = await deps.store.get(conclusionPath(s, r.replay)); return d ? { ok: true, status: 201, body: toConclusion(r.replay, d) } : fail(404, "not_found", "Conclusion not found"); }
  if ("ok" in r) return r;
  return { ok: true, status: 201, body: toConclusion(r.id, r.doc) };
}

export async function listConclusions(store: DocStore, s: Scope): Promise<Conclusion[]> {
  const rows = await store.list(`${base(s)}/conclusions`, { orderBy: "createdAt", limit: 100 });
  return rows.filter((r) => { try { assertSameScope(s, r.data); return true; } catch { return false; } }).map((r) => toConclusion(r.id, r.data));
}

export async function getConclusion(store: DocStore, s: Scope, id: string): Promise<Conclusion | null> {
  const d = await store.get(conclusionPath(s, id));
  try { assertSameScope(s, d); } catch { return null; }
  return d ? toConclusion(id, d) : null;
}

/** Editing creates a new conclusion version; earlier versions and the assessments made on them are untouched. */
export async function patchConclusion(deps: EvidenceDeps, s: Scope, actor: string, id: string, input: { expectedVersion: number; title?: string | undefined; draftText?: string | undefined; scope?: ConclusionScope | undefined }): Promise<{ ok: true; body: Conclusion } | CErr> {
  if (input.scope && !(await planExists(deps.store, s, input.scope.planVersionId))) return fail(422, "unprocessable", "The plan version was not found in this project");
  return deps.store.runTx(async (tx) => {
    const c = await tx.get(conclusionPath(s, id));
    try { assertSameScope(s, c); } catch { return fail(404, "not_found", "Conclusion not found"); }
    if (!c) return fail(404, "not_found", "Conclusion not found");
    if (c["version"] !== input.expectedVersion) return fail(409, "conflict", "Conclusion changed since you loaded it; reload and try again");
    const version = Number(c["version"]) + 1;
    const nowIso = deps.now().toISOString();
    const doc = { ...c, title: input.title ?? c["title"], draftText: input.draftText ?? c["draftText"], scope: input.scope ?? c["scope"], version };
    tx.set(conclusionPath(s, id), doc);
    tx.set(conclusionVersionPath(s, id, version), { schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, conclusionId: id, version, title: doc.title, draftText: doc.draftText, scope: doc.scope, actor, createdAt: nowIso });
    await appendAuditEvent(tx, s, { actorId: actor, action: "conclusion.revised", entityId: id, metadata: { version } }, nowIso);
    return { ok: true as const, body: toConclusion(id, doc) };
  });
}

/* ------------------------------------------------------------------ requesting an assessment */

export async function requestAssessment(deps: EvidenceDeps, s: Scope, actor: string, conclusionId: string, expectedVersion: number, idempotencyKey: string | undefined):
  Promise<{ ok: true; status: 202; body: { assessmentId: string; snapshotId: string; jobId: string; status: "queued" } } | CErr> {
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) return fail(400, "idempotency_key_required", "Idempotency-Key header (8-128 chars) is required");
  const pre = await deps.store.get(conclusionPath(s, conclusionId));
  try { assertSameScope(s, pre); } catch { return fail(404, "not_found", "Conclusion not found"); }
  if (!pre) return fail(404, "not_found", "Conclusion not found");
  const scope = pre["scope"] as ConclusionScope;
  // Freeze the evidence view before the transaction; it is deterministic for the state it read.
  const { manifest, sha256 } = await buildManifest(deps.store, s, { planVersionId: scope.planVersionId, cutoff: scope.cutoff });
  const now = deps.now();
  const nowIso = now.toISOString();
  const newId = deps.newId ?? randomUUID;
  const assessmentId = newId(), snapshotId = newId();
  const jobKey = `assess-${assessmentId}`;
  const hash = sha256Hex(JSON.stringify([conclusionId, expectedVersion]));
  return deps.store.runTx(async (tx) => {
    const idem = await readIdempotency(tx, s, actor, "POST assess", idempotencyKey, hash, now.getTime());
    if (idem?.kind === "conflict") return fail(409, "conflict", "Idempotency-Key reused with a different request");
    if (idem?.kind === "replay") return { ok: true as const, status: 202 as const, body: idem.response as { assessmentId: string; snapshotId: string; jobId: string; status: "queued" } };
    const c = await tx.get(conclusionPath(s, conclusionId));
    if (!c) return fail(404, "not_found", "Conclusion not found");
    if (c["version"] !== expectedVersion) return fail(409, "conflict", "Conclusion changed since you loaded it; reload and try again");
    tx.set(snapshotPath(s, snapshotId), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, manifest, sha256, planVersionId: manifest.planVersionId, planVersion: manifest.planVersion,
      cutoff: manifest.cutoff, observationCount: manifest.observations.length, createdAt: nowIso, invalidatedAt: null,
    });
    tx.set(assessmentPath(s, assessmentId), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, conclusionId, conclusionVersion: expectedVersion, draftText: c["draftText"], scope: c["scope"],
      snapshotId, snapshotSha256: sha256, jobId: jobKey, runStatus: "queued", errorCode: null, claims: [], limitations: [], provider: null, citedRevisionIds: [],
      reviewState: "proposed", reviewVersion: 1, createdBy: actor, createdAt: nowIso,
    });
    tx.set(conclusionPath(s, conclusionId), { ...c, latestAssessmentId: assessmentId });
    await enqueueOutboxJob(tx, s, { dedupeKey: jobKey, type: "assess_conclusion", resourceIds: { assessmentId }, extra: { submittedBy: actor, errorCode: null } }, nowIso);
    await appendAuditEvent(tx, s, { actorId: actor, action: "assessment.requested", entityId: assessmentId, metadata: { conclusionVersion: expectedVersion, observations: manifest.observations.length } }, nowIso);
    const response = { assessmentId, snapshotId, jobId: jobKey, status: "queued" as const };
    writeIdempotency(tx, s, actor, "POST assess", idempotencyKey, hash, response, now.getTime());
    return { ok: true as const, status: 202 as const, body: response };
  });
}

/* ------------------------------------------------------------------ the assessment worker */

const ProposalSchema = z.object({
  snapshot_id: z.string(),
  limitations: z.array(z.string()),
  claims: z.array(z.object({
    text: z.string(), label: LabelSchema, rationale: z.string(),
    citations: z.array(z.object({ revision_id: z.string(), start_char: z.number().int().min(0), end_char: z.number().int().min(1), quote: z.string() }).strict()),
  }).strict()).min(1),
}).strict();

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => { t = setTimeout(() => reject(new Error("provider_timeout")), ms); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}

const ruleRationale = (label: LabelValue, f: ScopeFacts | null): string => {
  if (!f) return label === "out_of_scope" ? "This claim is outside what the project evaluates." : "No checkable scope could be determined, so the submitted evidence cannot support or contradict this claim.";
  return `Rule-based result over ${f.universe} expected slot(s): ${f.supported} cleanly supported, ${f.opposed} contrary, ${f.conflicted} conflicting, ${f.missing} without a confirmed observation (label: ${label}).`;
};

/**
 * Worker for `assess_conclusion`: split into atomic claims, compute deterministic scope facts per claim, ask the provider
 * to explain and cite, then VALIDATE: strict schemas, citations must be exact slices of snapshot revisions (one bad
 * citation rejects the whole run: no verdict is stored), and the evidence rules outrank the model's label.
 * A provider failure is a visible failed job, never an "insufficient" verdict.
 */
export async function processAssessJob(deps: EvidenceDeps, s: Scope, jobKey: string): Promise<JobOutcome> {
  const claimed = await deps.store.runTx(async (tx) => {
    const job = await tx.get(jobPath(s, jobKey));
    if (!job || job["status"] !== "queued" || job["type"] !== "assess_conclusion") return null;
    try { assertSameScope(s, job); } catch { return null; }
    const assessmentId = (job["resourceIds"] as Record<string, string> | undefined)?.["assessmentId"];
    if (!assessmentId) return null;
    const a = await tx.get(assessmentPath(s, assessmentId));
    try { assertSameScope(s, a); } catch { tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: "scope_mismatch" }); return "cancelled" as const; }
    if (!a) { tx.set(jobPath(s, jobKey), { ...job, status: "cancelled", errorCode: "assessment_missing" }); return "cancelled" as const; }
    const attempt = (typeof job["attempts"] === "number" ? job["attempts"] : 0) + 1;
    tx.set(jobPath(s, jobKey), { ...job, status: "running", attempts: attempt, startedAt: deps.now().toISOString() });
    tx.set(assessmentPath(s, assessmentId), { ...a, runStatus: "running" });
    return { assessmentId, attempt };
  });
  if (claimed === null) return "noop";
  if (claimed === "cancelled") return "cancelled";

  const started = Date.now();
  let result: { claims: AssessmentClaim[]; limitations: string[]; cited: string[]; provider: { mode: "mock" | "live"; model: string; promptVersion: string } } | null = null;
  let failure: { code: string; retryable: boolean } | null = null;
  try {
    result = await runAssessment(deps, s, claimed.assessmentId);
  } catch (e) {
    if (e instanceof ProviderNotConfiguredError) failure = { code: "provider_not_configured", retryable: false };
    else if (e instanceof InvalidProviderOutputError) failure = { code: "invalid_provider_output", retryable: false };
    else if (e instanceof Error && e.message === "provider_timeout") failure = { code: "provider_timeout", retryable: true };
    else failure = { code: "provider_error", retryable: true };
  }

  return deps.store.runTx(async (tx): Promise<JobOutcome> => {
    const job = await tx.get(jobPath(s, jobKey));
    const a = await tx.get(assessmentPath(s, claimed.assessmentId));
    const nowIso = deps.now().toISOString();
    if (!job || !a || job["status"] !== "running" || job["attempts"] !== claimed.attempt) return "aborted";
    if (result) {
      tx.set(assessmentPath(s, claimed.assessmentId), { ...a, runStatus: "succeeded", errorCode: null, claims: result.claims, limitations: result.limitations, citedRevisionIds: result.cited, provider: result.provider, elapsedMs: Date.now() - started, completedAt: nowIso });
      tx.set(jobPath(s, jobKey), { ...job, status: "succeeded", errorCode: null, finishedAt: nowIso, providerMode: result.provider.mode });
      const counts: Record<string, number> = {};
      for (const c of result.claims) counts[c.label] = (counts[c.label] ?? 0) + 1;
      await appendAuditEvent(tx, s, { actorId: null, action: "assessment.completed", entityId: claimed.assessmentId, metadata: { claims: result.claims.length, providerMode: result.provider.mode, promptVersion: result.provider.promptVersion, ...counts } }, nowIso);
      return "succeeded";
    }
    const f = failure ?? { code: "unknown", retryable: false };
    if (f.retryable && claimed.attempt < MAX_ATTEMPTS) {
      tx.set(jobPath(s, jobKey), { ...job, status: "queued", errorCode: f.code });
      tx.set(assessmentPath(s, claimed.assessmentId), { ...a, runStatus: "queued" });
      return "requeued";
    }
    tx.set(jobPath(s, jobKey), { ...job, status: "failed", errorCode: f.code, finishedAt: nowIso });
    tx.set(assessmentPath(s, claimed.assessmentId), { ...a, runStatus: "failed", errorCode: f.code, claims: [], limitations: [] });
    await appendAuditEvent(tx, s, { actorId: null, action: "assessment.failed", entityId: claimed.assessmentId, metadata: { errorCode: f.code } }, nowIso);
    return "failed";
  });
}

async function runAssessment(deps: EvidenceDeps, s: Scope, assessmentId: string) {
  const a = await deps.store.get(assessmentPath(s, assessmentId));
  if (!a) throw new Error("assessment_missing");
  const snap = await deps.store.get(snapshotPath(s, String(a["snapshotId"])));
  assertSameScope(s, snap);
  const manifest = snap!["manifest"] as Manifest;
  const scope = a["scope"] as ConclusionScope;
  const provider = deps.provider;

  const split = SplitOutputSchema.safeParse(await withTimeout(provider.splitConclusion({
    text: String(a["draftText"]),
    defaults: { eventType: scope.eventType ?? null, referenceDate: scope.referenceDate, utcOffset: scope.utcOffset, onTimeBy: scope.onTimeBy ?? null },
  }), CALL_TIMEOUT_MS));
  if (!split.success || split.data.providerMode !== provider.mode) throw new InvalidProviderOutputError("split output failed validation");

  const plan = manifest.planVersionId ? await loadPlan(deps.store, s, manifest.planVersionId) : null;
  const slots = plan?.slots ?? [];
  const observations: ScopedObservation[] = manifest.observations.map((o) => ({ claimId: o.c, evidenceId: o.e, revisionId: o.r, locationCode: o.l, eventType: o.t, eventMs: o.m }));
  const obsById = new Map(observations.map((o) => [o.claimId, o]));
  const conflicted = new Set(manifest.conflictedClaimIds);
  const allowedRevisions = new Set(observations.map((o) => o.revisionId));
  const revisionText = new Map<string, string>();
  const textOf = async (revisionId: string): Promise<string | null> => {
    if (revisionText.has(revisionId)) return revisionText.get(revisionId)!;
    const r = await deps.store.get(revisionPath(s, revisionId));
    try { assertSameScope(s, r); } catch { return null; }
    if (!r) return null;
    revisionText.set(revisionId, String(r["text"]));
    return String(r["text"]);
  };

  const claims: AssessmentClaim[] = [];
  const cited = new Set<string>();
  const limitations = new Set<string>([
    "Labels describe the submitted evidence only; they do not verify that any report is true.",
    "Unreviewed, rejected, excluded, withdrawn or superseded material is not used.",
  ]);
  if (manifest.truncated) limitations.add("The evidence snapshot was truncated at the maximum size; some confirmed observations were not considered.");

  for (const atom of split.data.atoms) {
    const scopeV: AtomScope | null = atom.scope as AtomScope | null;
    const facts = scopeV ? evaluateScope(scopeV, slots, observations, conflicted) : null;
    const excerpts: Excerpt[] = [];
    if (scopeV && facts) {
      const rule = scopeV.timeRule;
      const sat = (ms: number) => !rule || (rule.op === "at" ? Math.floor(ms / 60_000) === Math.floor(rule.ms / 60_000) : rule.op === "not_after" ? ms <= rule.ms : ms >= rule.ms);
      const counts = { supports: 0, opposes: 0 };
      for (const slot of facts.perSlot) for (const cid of slot.claimIds) {
        const o = obsById.get(cid);
        if (!o) continue;
        const rel = sat(o.eventMs) ? "supports" : "opposes";
        if (counts[rel] >= 15) continue;
        const c = await deps.store.get(claimPath(s, cid));
        if (!c || !c["span"]) continue;
        const span = c["span"] as { start: number; end: number };
        excerpts.push({ revisionId: o.revisionId, start: span.start, end: span.end, quote: String(c["quote"]), locationCode: o.locationCode, relation: rel });
        counts[rel]++;
      }
    }
    const raw = await withTimeout(provider.assessClaim({
      claimText: atom.text, scope: scopeV,
      facts: facts ? { universe: facts.universe, supported: facts.supported, opposed: facts.opposed, conflicted: facts.conflicted, missing: facts.missing, perSlot: facts.perSlot.map((p) => ({ locationCode: p.locationCode, status: p.status })) } : null,
      excerpts, snapshotId: String(a["snapshotId"]),
    }), CALL_TIMEOUT_MS);
    const out = AssessOutputSchema.safeParse(raw);
    if (!out.success || out.data.providerMode !== provider.mode) throw new InvalidProviderOutputError("assessment output failed validation");

    // One invalid citation rejects the whole run (AT-11): no partial verdicts.
    for (const c of out.data.citations) {
      if (!allowedRevisions.has(c.revisionId)) throw new InvalidProviderOutputError("citation outside the snapshot");
      const text = await textOf(c.revisionId);
      if (text === null || !spanMatchesQuote(text, { start: c.start, end: c.end }, c.quote)) throw new InvalidProviderOutputError("citation does not match source text");
    }

    const fin = finalizeLabel(atom.text, out.data.label, scopeV, facts);
    let citations: CitationValue[] = out.data.citations;
    const notes = [...fin.notes];
    if (fin.label === "out_of_scope") citations = [];
    else if (["supported", "contradicted", "mixed"].includes(fin.label) && citations.length === 0) {
      // No zero-evidence verdicts: fall back to the excerpts the rules themselves selected.
      const want = fin.label === "contradicted" ? ["opposes"] : fin.label === "supported" ? ["supports"] : ["supports", "opposes"];
      citations = excerpts.filter((e) => want.includes(e.relation)).slice(0, 6).map((e) => ({ revisionId: e.revisionId, start: e.start, end: e.end, quote: e.quote }));
      notes.push("The model supplied no citations; the excerpts selected by the evidence rules are cited instead.");
    }
    for (const c of citations) cited.add(c.revisionId);
    for (const l of facts?.limitations ?? []) limitations.add(l);

    claims.push({
      text: atom.text, label: fin.label, aiLabel: fin.aiLabel, overridden: fin.overridden,
      rationale: fin.overridden || fin.label === "out_of_scope" ? ruleRationale(fin.label, facts) : out.data.rationale,
      notes, scope: scopeV, facts: facts ? { universe: facts.universe, supported: facts.supported, opposed: facts.opposed, conflicted: facts.conflicted, missing: facts.missing } : null,
      citations, limitations: facts?.limitations ?? [],
    });
  }

  // Final gate: the stored result must match the published assessment schema exactly.
  ProposalSchema.parse({
    snapshot_id: String(a["snapshotId"]), limitations: [...limitations],
    claims: claims.map((c) => ({ text: c.text, label: c.label, rationale: c.rationale, citations: c.citations.map((x) => ({ revision_id: x.revisionId, start_char: x.start, end_char: x.end, quote: x.quote })) })),
  });
  return { claims, limitations: [...limitations], cited: [...cited], provider: { mode: provider.mode, model: split.data.model, promptVersion: split.data.promptVersion } };
}

/* ------------------------------------------------------------------ reading and reviewing */

async function toAssessment(store: DocStore, s: Scope, id: string, d: Record<string, unknown>): Promise<Assessment> {
  const snap = await store.get(snapshotPath(s, String(d["snapshotId"])));
  const manifest = snap?.["manifest"] as Manifest | undefined;
  const scope = d["scope"] as ConclusionScope;
  let freshness: Assessment["freshness"] = "fresh";
  let reasons: string[] = [];
  if (d["runStatus"] === "succeeded" && manifest) {
    const f = await computeFreshness(store, s, { snapshotSha256: String(d["snapshotSha256"]), manifest, citedRevisionIds: (d["citedRevisionIds"] as string[]) ?? [], scopePlanVersionId: scope.planVersionId, cutoff: scope.cutoff });
    freshness = f.freshness; reasons = f.reasons;
  }
  const decRows = await store.list(`${base(s)}/review_decisions`, { whereEq: ["assessmentId", id], orderBy: "version", limit: 100 });
  return {
    id, conclusionId: String(d["conclusionId"]), conclusionVersion: Number(d["conclusionVersion"]), draftText: String(d["draftText"]),
    snapshotId: String(d["snapshotId"]), snapshotSha256: String(d["snapshotSha256"]),
    snapshot: { planVersion: (snap?.["planVersion"] as number | null) ?? null, observationCount: Number(snap?.["observationCount"] ?? 0), cutoff: (snap?.["cutoff"] as string | null) ?? null },
    runStatus: d["runStatus"] as Assessment["runStatus"], jobId: String(d["jobId"]), errorCode: (d["errorCode"] as string | null) ?? null,
    claims: (d["claims"] as AssessmentClaim[]) ?? [], limitations: (d["limitations"] as string[]) ?? [],
    provider: (d["provider"] as Assessment["provider"]) ?? null, freshness, freshnessReasons: reasons,
    reviewState: d["reviewState"] as Assessment["reviewState"], reviewVersion: Number(d["reviewVersion"]),
    decisions: decRows.map((r) => ({ version: Number(r.data["version"]), action: r.data["action"] as "accept" | "revise" | "reject", finalLabels: r.data["finalLabels"] as { claimIndex: number; label: LabelValue }[], reason: (r.data["reason"] as string | null) ?? null, actorId: String(r.data["actorId"]), at: String(r.data["createdAt"]) })),
    createdAt: String(d["createdAt"]), notice: NOTICE,
  };
}

export async function getAssessment(store: DocStore, s: Scope, id: string): Promise<Assessment | null> {
  const d = await store.get(assessmentPath(s, id));
  try { assertSameScope(s, d); } catch { return null; }
  return d ? toAssessment(store, s, id, d) : null;
}

export async function listAssessments(store: DocStore, s: Scope, conclusionId: string): Promise<Assessment[]> {
  const rows = await store.list(`${base(s)}/assessments`, { whereEq: ["conclusionId", conclusionId], orderBy: "createdAt", limit: 50 });
  const out: Assessment[] = [];
  for (const r of rows) { try { assertSameScope(s, r.data); } catch { continue; } out.push(await toAssessment(store, s, r.id, r.data)); }
  return out;
}

export interface ReviewInput { action: "accept" | "revise" | "reject"; finalLabels?: Array<{ claimIndex: number; label: LabelValue }> | undefined; reason?: string | undefined; expectedVersion: number }

/**
 * Human decision on an assessment: an append-only decision record, never an edit of the model output. accept/revise need a
 * FRESH assessment; a revised label may be more cautious than the evidence rules but never "supported" beyond them;
 * revise and reject need a reason. A stale expectedVersion is a 409, so two reviewers cannot overwrite each other.
 */
export async function reviewAssessment(deps: EvidenceDeps, s: Scope, actor: string, id: string, input: ReviewInput): Promise<{ ok: true; body: Assessment } | CErr> {
  const pre = await getAssessment(deps.store, s, id);
  if (!pre) return fail(404, "not_found", "Assessment not found");
  if (pre.runStatus !== "succeeded") return fail(409, "conflict", "The assessment run has not produced a result");
  if (pre.reviewVersion !== input.expectedVersion) return fail(409, "conflict", "Assessment changed since you loaded it; reload and review again");
  if (input.action !== "reject" && pre.freshness !== "fresh") return fail(409, "conflict", `This assessment is ${pre.freshness}; request a new assessment before accepting or revising`);
  const reason = input.reason?.trim() ?? "";
  let finalLabels = pre.claims.map((c, i) => ({ claimIndex: i, label: c.label as LabelValue }));
  if (input.action === "reject" && !reason) return fail(422, "unprocessable", "A reason is required to reject an assessment");
  if (input.action === "revise") {
    if (!reason) return fail(422, "unprocessable", "A reason is required to revise an assessment");
    const changes = input.finalLabels ?? [];
    if (changes.length === 0) return fail(422, "unprocessable", "Provide at least one revised label");
    for (const ch of changes) {
      const claim = pre.claims[ch.claimIndex];
      if (!claim) return fail(422, "unprocessable", `Claim ${ch.claimIndex} does not exist`);
      if (!reviewerLabelAllowed(ch.label, claim.label)) return fail(422, "unprocessable", `A label of "supported" cannot be set where the evidence rules give "${claim.label}"`);
      finalLabels = finalLabels.map((f) => (f.claimIndex === ch.claimIndex ? { claimIndex: ch.claimIndex, label: ch.label } : f));
    }
    if (finalLabels.every((f, i) => f.label === pre.claims[i]!.label)) return fail(422, "unprocessable", "The revision changes no label; accept instead");
  }
  return deps.store.runTx(async (tx) => {
    const d = await tx.get(assessmentPath(s, id));
    if (!d) return fail(404, "not_found", "Assessment not found");
    if (d["reviewVersion"] !== input.expectedVersion) return fail(409, "conflict", "Assessment changed since you loaded it; reload and review again");
    const version = Number(d["reviewVersion"]) + 1;
    const nowIso = deps.now().toISOString();
    const state = input.action === "accept" ? "accepted" : input.action === "revise" ? "revised" : "rejected";
    tx.set(decisionPath(s, id, version), {
      schemaVersion: 1, orgId: s.orgId, projectId: s.projectId, assessmentId: id, version, action: input.action, finalLabels, reason: reason || null,
      actorId: actor, createdAt: nowIso, snapshotSha256: d["snapshotSha256"],
    });
    tx.set(assessmentPath(s, id), { ...d, reviewState: state, reviewVersion: version });
    await appendAuditEvent(tx, s, { actorId: actor, action: "assessment.reviewed", entityId: id, metadata: { decision: input.action, version } }, nowIso);
    return { ok: true as const, body: { ...pre, reviewState: state, reviewVersion: version, decisions: [...pre.decisions, { version, action: input.action, finalLabels, reason: reason || null, actorId: actor, at: nowIso }] } };
  });
}

