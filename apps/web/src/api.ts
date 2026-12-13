import { auth } from "./firebase";
import {
  EvidenceDetailSchema, EvidenceListResponseSchema, JobSchema, SubmitResponseSchema,
  type EvidenceDetail, type EvidenceListResponse, type SubmitResponse, type Job, type OriginKind,
  ComplaintListResponseSchema, ComplaintSchema, type Complaint, type ComplaintListResponse,
  TriageListResponseSchema, TriageSchema, type Triage, type TriageCategory, type TriageListResponse,
} from "@evidencegap/contracts";

export const ORG = "demo-org";
export const PROJECT = "demo-project";
const base = `/api/v1/organisations/${ORG}/projects/${PROJECT}`;

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const user = auth.currentUser;
  if (!user) throw new ApiError(401, "Not signed in");
  const token = await user.getIdToken();
  const r = await fetch(base + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: "Bearer " + token } });
  const json: unknown = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (json as { error?: { message?: string } }).error?.message ?? "Request failed";
    throw new ApiError(r.status, msg);
  }
  return json;
}

export interface Meta { pseudonym: string; originKind: OriginKind; eventTime?: string; reportLanguage?: string }

export async function submitText(text: string, meta: Meta, idempotencyKey: string): Promise<SubmitResponse> {
  const body = JSON.stringify({ text, pseudonym: meta.pseudonym, originKind: meta.originKind, ...(meta.eventTime ? { eventTime: meta.eventTime } : {}), ...(meta.reportLanguage ? { reportLanguage: meta.reportLanguage } : {}) });
  return SubmitResponseSchema.parse(await call("/evidence", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body }));
}

export async function submitFile(file: File, meta: Meta, idempotencyKey: string): Promise<SubmitResponse> {
  const headers: Record<string, string> = {
    "Content-Type": file.type || "application/octet-stream", "Idempotency-Key": idempotencyKey,
    "X-Source-Pseudonym": meta.pseudonym, "X-Origin-Kind": meta.originKind,
  };
  if (meta.eventTime) headers["X-Event-Time"] = meta.eventTime;
  return SubmitResponseSchema.parse(await call("/evidence", { method: "POST", headers, body: file }));
}

export async function listEvidence(): Promise<EvidenceListResponse> {
  return EvidenceListResponseSchema.parse(await call("/evidence?limit=50"));
}
export async function getEvidence(id: string): Promise<EvidenceDetail> {
  return EvidenceDetailSchema.parse(await call("/evidence/" + encodeURIComponent(id)));
}
export async function retryJob(id: string): Promise<void> {
  await call("/jobs/" + encodeURIComponent(id) + "/retry", { method: "POST" });
}
export type { Job };
export { JobSchema };

/* ---- M2: plans, coverage, claims ---- */
import {
  ClaimListResponseSchema, ClaimSchema, CoverageResponseSchema, PlanCommitResponseSchema, PlanPreviewResponseSchema,
  type Claim, type CoverageResponse, type PlanCommitResponse, type PlanPreviewResponse, type StructuredClaim,
} from "@evidencegap/contracts";

const jsonInit = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
});
export type PlanSource = { csv: string } | { slots: unknown[] };

export async function getCoverage(): Promise<CoverageResponse> {
  return CoverageResponseSchema.parse(await call("/coverage"));
}
export async function previewPlan(src: PlanSource): Promise<PlanPreviewResponse> {
  return PlanPreviewResponseSchema.parse(await call("/plans/preview", jsonInit("POST", src)));
}
export async function commitPlan(src: PlanSource, reason: string, key: string): Promise<PlanCommitResponse> {
  return PlanCommitResponseSchema.parse(await call("/plans", jsonInit("POST", { ...src, reason }, { "Idempotency-Key": key })));
}
export async function excludeSlots(slotKeys: string[], reason: string, key: string): Promise<PlanCommitResponse> {
  return PlanCommitResponseSchema.parse(await call("/plans/exclusions", jsonInit("POST", { slotKeys, reason }, { "Idempotency-Key": key })));
}
export async function listClaims(evidenceId: string): Promise<Claim[]> {
  return ClaimListResponseSchema.parse(await call("/claims?evidenceId=" + encodeURIComponent(evidenceId))).items;
}
export async function reviewClaim(id: string, b: { decision: "confirmed" | "rejected"; corrected?: StructuredClaim; reason?: string; expectedVersion: number }): Promise<Claim> {
  return ClaimSchema.parse(await call("/claims/" + encodeURIComponent(id) + "/review", jsonInit("POST", b)));
}
export async function reviseEvidence(id: string, b: { correctedText: string; reason: string; expectedVersion: number }): Promise<void> {
  await call("/evidence/" + encodeURIComponent(id) + "/revisions", jsonInit("POST", b));
}

/* ---- M3: relationships, tasks, eligibility ---- */
import {
  AnalyseResponseSchema, RelationshipListResponseSchema, RelationshipSchema, TaskListResponseSchema, TaskSchema,
  type Relationship, type RelationshipListResponse, type Task,
} from "@evidencegap/contracts";

export async function analyseRelationships(key: string): Promise<string> {
  return AnalyseResponseSchema.parse(await call("/relationships/analyse", { method: "POST", headers: { "Idempotency-Key": key } })).jobId;
}
export async function listRelationships(): Promise<RelationshipListResponse> {
  return RelationshipListResponseSchema.parse(await call("/relationships"));
}
export async function reviewRelationship(id: string, b: { decision: "accepted" | "rejected"; reason?: string; expectedVersion: number }): Promise<Relationship> {
  return RelationshipSchema.parse(await call("/relationships/" + encodeURIComponent(id) + "/review", jsonInit("POST", b)));
}
export async function listTasks(): Promise<Task[]> {
  return TaskListResponseSchema.parse(await call("/tasks")).items;
}
export async function createTask(b: { title: string; description?: string; assigneeId?: string; dueAt?: string; evidenceIds?: string[]; relationshipId?: string }, key: string): Promise<Task> {
  return TaskSchema.parse(await call("/tasks", jsonInit("POST", b, { "Idempotency-Key": key })));
}
export async function patchTask(id: string, b: { expectedVersion: number; status?: Task["status"]; resolution?: string; assigneeId?: string | null; reason?: string; evidenceIds?: string[]; claimsNewObservation?: boolean }): Promise<Task> {
  return TaskSchema.parse(await call("/tasks/" + encodeURIComponent(id), jsonInit("PATCH", b)));
}
export async function setEligibility(evidenceId: string, b: { eligibility: "active" | "excluded" | "withdrawn"; reason: string; expectedVersion: number }): Promise<void> {
  await call("/evidence/" + encodeURIComponent(evidenceId) + "/eligibility", jsonInit("POST", b));
}

/* ---- M4: conclusions and assessments ---- */
import {
  AssessResponseSchema, AssessmentSchema, ConclusionListResponseSchema, ConclusionSchema,
  type Assessment, type Conclusion, type ConclusionScope, type LabelValue,
} from "@evidencegap/contracts";

export async function listConclusions(): Promise<Conclusion[]> {
  return ConclusionListResponseSchema.parse(await call("/conclusions")).items;
}
export async function createConclusion(b: { title: string; draftText: string; scope: ConclusionScope }, key: string): Promise<Conclusion> {
  return ConclusionSchema.parse(await call("/conclusions", jsonInit("POST", b, { "Idempotency-Key": key })));
}
export async function assessConclusion(id: string, expectedVersion: number, key: string): Promise<string> {
  return AssessResponseSchema.parse(await call("/conclusions/" + encodeURIComponent(id) + "/assess", jsonInit("POST", { expectedVersion }, { "Idempotency-Key": key }))).assessmentId;
}
export async function getAssessment(id: string): Promise<Assessment> {
  return AssessmentSchema.parse(await call("/assessments/" + encodeURIComponent(id)));
}
export async function reviewAssessment(id: string, b: { action: "accept" | "revise" | "reject"; finalLabels?: Array<{ claimIndex: number; label: LabelValue }>; reason?: string; expectedVersion: number }): Promise<void> {
  await call("/assessments/" + encodeURIComponent(id) + "/review", jsonInit("POST", b));
}

/* ---- M5: exports and audit ---- */
import {
  AuditListResponseSchema, ExportCreateResponseSchema, ExportListResponseSchema,
  type AuditListResponse, type ExportRecord,
} from "@evidencegap/contracts";

export async function requestExport(assessmentId: string, format: "markdown" | "json", expectedVersion: number, key: string, acknowledgePersonalData = false): Promise<string> {
  return ExportCreateResponseSchema.parse(await call("/exports", jsonInit("POST", { assessmentId, format, expectedVersion, ...(acknowledgePersonalData ? { acknowledgePersonalData: true } : {}) }, { "Idempotency-Key": key }))).exportId;
}
export async function listExports(assessmentId: string): Promise<ExportRecord[]> {
  return ExportListResponseSchema.parse(await call("/exports?assessmentId=" + encodeURIComponent(assessmentId))).items;
}
/** Authorised download: the server re-validates the source on every request. Returns the file as a Blob. */
export async function downloadExport(id: string): Promise<{ blob: Blob; filename: string }> {
  const user = auth.currentUser;
  if (!user) throw new ApiError(401, "Not signed in");
  const r = await fetch(base + "/exports/" + encodeURIComponent(id) + "/download", { headers: { Authorization: "Bearer " + (await user.getIdToken()) } });
  if (!r.ok) {
    const j: unknown = await r.json().catch(() => ({}));
    throw new ApiError(r.status, (j as { error?: { message?: string } }).error?.message ?? "Download failed");
  }
  const m = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "");
  return { blob: await r.blob(), filename: m?.[1] ?? "evidencegap-export" };
}
export async function listAudit(limit: number, cursor?: string): Promise<AuditListResponse> {
  return AuditListResponseSchema.parse(await call("/audit?limit=" + limit + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")));
}

/* ---- M7: permanent deletion ---- */
import { DeletionListResponseSchema, type DeletionView } from "@evidencegap/contracts";

export async function deleteEvidence(id: string, b: { reason: string; expectedVersion: number; confirmation: string }): Promise<void> {
  await call("/evidence/" + encodeURIComponent(id), jsonInit("DELETE", b));
}
export async function listDeletions(): Promise<DeletionView[]> {
  return DeletionListResponseSchema.parse(await call("/deletions")).items;
}

/* ---- M7: membership ---- */
import { AssignableListResponseSchema, MemberListResponseSchema, MemberSchema, type Assignable, type Member } from "@evidencegap/contracts";

export async function listMembers(): Promise<Member[]> { return MemberListResponseSchema.parse(await call("/members")).items; }
export async function listAssignable(): Promise<Assignable[]> { return AssignableListResponseSchema.parse(await call("/assignable")).items; }
export async function addMember(email: string, role: Member["role"]): Promise<Member> { return MemberSchema.parse(await call("/members", jsonInit("POST", { email, role }))); }
export async function changeMemberRole(uid: string, role: Member["role"], expectedVersion: number): Promise<Member> {
  return MemberSchema.parse(await call("/members/" + encodeURIComponent(uid), jsonInit("PATCH", { role, expectedVersion })));
}
export async function revokeMember(uid: string, expectedVersion: number): Promise<Member> {
  return MemberSchema.parse(await call("/members/" + encodeURIComponent(uid), jsonInit("DELETE", { expectedVersion })));
}

export async function getTriage(): Promise<TriageListResponse> {
  return TriageListResponseSchema.parse(await call("/triage"));
}
export async function reviewTriage(evidenceId: string, b: { decision: "confirmed" | "changed" | "rejected"; category?: TriageCategory; severity?: number; reason?: string; expectedVersion: number }): Promise<Triage> {
  return TriageSchema.parse(await call("/triage/" + encodeURIComponent(evidenceId) + "/review", jsonInit("POST", b)));
}

export async function listComplaints(): Promise<ComplaintListResponse> {
  return ComplaintListResponseSchema.parse(await call("/complaints"));
}
export async function sendComplaint(b: { kind: string; message: string; subjectType?: string }, key: string): Promise<void> {
  await call("/complaints", jsonInit("POST", b, { "Idempotency-Key": key }));
}
export async function updateComplaint(id: string, b: { action: "take" | "resolve" | "not_actionable"; reason?: string; expectedVersion: number }): Promise<Complaint> {
  return ComplaintSchema.parse(await call("/complaints/" + encodeURIComponent(id), jsonInit("PATCH", b)));
}
