import type { EvidenceDetail, EvidenceListResponse, EvidenceSummary, Job, Role } from "@evidencegap/contracts";
import { assertSameScope, hasRoleAtLeast, type Scope } from "@evidencegap/domain";
import { evidencePath, jobPath, revisionPath } from "./evidence.js";
import type { DocStore } from "./store.js";

const s = (v: unknown) => String(v ?? "");

function toSummary(id: string, d: Record<string, unknown>): EvidenceSummary {
  return {
    id, kind: d["kind"] as EvidenceSummary["kind"], mime: s(d["mime"]), sizeBytes: Number(d["sizeBytes"]),
    status: d["status"] as EvidenceSummary["status"], eligibility: d["eligibility"] as EvidenceSummary["eligibility"],
    submittedBy: s(d["submittedBy"]), receivedAt: s(d["receivedAt"]), eventTime: (d["eventTime"] as string | null) ?? null,
    sourcePseudonym: s(d["sourcePseudonym"]), jobId: (d["jobId"] as string | null) ?? null, reportLanguage: (d["reportLanguage"] as EvidenceSummary["reportLanguage"]) ?? null,
  };
}

function toJob(id: string, d: Record<string, unknown>): Job {
  return { id, type: s(d["type"]), status: d["status"] as Job["status"], attempts: Number(d["attempts"] ?? 0), errorCode: (d["errorCode"] as string | null) ?? null };
}

/** Contributors see only their own submissions; analyst+ see all. Anything else is "not found". */
const canSee = (role: Role, actorId: string, d: Record<string, unknown>) => hasRoleAtLeast(role, "analyst") || d["submittedBy"] === actorId;

const CURSOR_RE = /^[A-Za-z0-9_-]{1,512}$/;

export async function listEvidence(
  store: DocStore, scope: Scope, actorId: string, role: Role, opts: { limit: number; cursor?: string | undefined },
): Promise<EvidenceListResponse | "bad_cursor"> {
  let after: [string, string] | undefined;
  if (opts.cursor !== undefined) {
    const decoded = CURSOR_RE.test(opts.cursor) ? Buffer.from(opts.cursor, "base64url").toString("utf8") : "";
    const i = decoded.indexOf("|");
    if (i < 1 || i === decoded.length - 1) return "bad_cursor";
    after = [decoded.slice(0, i), decoded.slice(i + 1)];
  }
  const rows = await store.list(`orgs/${scope.orgId}/projects/${scope.projectId}/evidence`, {
    ...(hasRoleAtLeast(role, "analyst") ? {} : { whereEq: ["submittedBy", actorId] as [string, string] }),
    orderBy: "receivedAt", direction: "asc", ...(after ? { after } : {}), limit: opts.limit + 1,
  });
  const visible = rows.filter((r) => { try { assertSameScope(scope, r.data); } catch { return false; } return r.data["eligibility"] !== "deleted" && canSee(role, actorId, r.data); });
  const page = visible.slice(0, opts.limit);
  const last = page[page.length - 1];
  const next_cursor = visible.length > opts.limit && last ? Buffer.from(`${s(last.data["receivedAt"])}|${last.id}`).toString("base64url") : null;
  return { items: page.map((r) => toSummary(r.id, r.data)), next_cursor };
}

export async function getEvidenceDetail(store: DocStore, scope: Scope, actorId: string, role: Role, evidenceId: string): Promise<EvidenceDetail | null> {
  const d = await store.get(evidencePath(scope, evidenceId));
  if (!d) return null;
  try { assertSameScope(scope, d); } catch { return null; }
  if (d["eligibility"] === "deleted") return null; // permanently deleted: only a tombstone remains
  if (!canSee(role, actorId, d)) return null;
  if (d["eligibility"] === "deletion_pending") {
    // Hidden immediately: no text, no job details, no hash while the purge runs.
    return { ...toSummary(evidenceId, d), sha256: "", sourceStatus: "unverified", version: Number(d["version"] ?? 1), currentRevision: null, job: null, claimsJob: null };
  }
  let currentRevision: EvidenceDetail["currentRevision"] = null;
  if (typeof d["currentRevisionId"] === "string") {
    const r = await store.get(revisionPath(scope, d["currentRevisionId"]));
    if (r) {
      try { assertSameScope(scope, r); currentRevision = { id: d["currentRevisionId"], sequence: Number(r["sequence"]), text: s(r["text"]) }; } catch { /* fail closed */ }
    }
  }
  const j = typeof d["jobId"] === "string" ? await store.get(jobPath(scope, d["jobId"])) : null;
  const cjKey = typeof d["currentRevisionId"] === "string" ? `claims-${d["currentRevisionId"]}` : null;
  const cj = cjKey ? await store.get(jobPath(scope, cjKey)) : null;
  return { ...toSummary(evidenceId, d), sha256: s(d["sha256"]), sourceStatus: "unverified", version: Number(d["version"] ?? 1), currentRevision, job: j ? toJob(s(d["jobId"]), j) : null, claimsJob: cj && cjKey ? toJob(cjKey, cj) : null };
}

export async function getJobForActor(store: DocStore, scope: Scope, actorId: string, role: Role, jobKey: string): Promise<Job | null> {
  const j = await store.get(jobPath(scope, jobKey));
  if (!j) return null;
  try { assertSameScope(scope, j); } catch { return null; }
  if (!(hasRoleAtLeast(role, "analyst") || j["submittedBy"] === actorId)) return null;
  return toJob(jobKey, j);
}
