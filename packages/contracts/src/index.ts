import { z } from "zod";

export const ROLES = ["contributor", "analyst", "reviewer", "admin"] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

const Id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
export const OrgIdSchema = Id;
export const ProjectIdSchema = Id;

/** Document at orgs/{orgId}/projects/{projectId}/members/{uid}. Server-written only. */
export const ProjectMembershipSchema = z.object({
  schemaVersion: z.literal(1),
  orgId: OrgIdSchema,
  projectId: ProjectIdSchema,
  uid: z.string().min(1),
  role: RoleSchema,
  active: z.boolean(),
});
export type ProjectMembership = z.infer<typeof ProjectMembershipSchema>;

export const ProviderModeSchema = z.enum(["mock", "live"]);
export type ProviderMode = z.infer<typeof ProviderModeSchema>;

/** AI output contracts. Unparseable or invalid output fails closed (docs/AI_PIPELINE.md). */
export const SpanSchema = z.object({ start: z.number().int().min(0), end: z.number().int().min(1) });
/** Structured fields of a claim. Unknown stays null; the model never invents values. */
export const StructuredClaimSchema = z.object({
  locationCode: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/).nullable(),
  eventType: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).nullable(),
  eventTime: z.string().datetime({ offset: true }).nullable(),
});
export type StructuredClaim = z.infer<typeof StructuredClaimSchema>;

export const ProposedClaimSchema = z.object({
  proposition: z.string().min(1).max(2000),
  span: SpanSchema,
  quote: z.string().min(1),
  structured: StructuredClaimSchema,
});
export type ProposedClaim = z.infer<typeof ProposedClaimSchema>;
export const ExtractClaimsOutputSchema = z.object({
  providerMode: ProviderModeSchema,
  promptVersion: z.string(),
  claims: z.array(ProposedClaimSchema).max(200),
});
export type ExtractClaimsOutput = z.infer<typeof ExtractClaimsOutputSchema>;

export const HealthLiveSchema = z.object({
  status: z.literal("ok"),
  providerMode: ProviderModeSchema,
  synthetic: z.boolean(),
});
export type HealthLive = z.infer<typeof HealthLiveSchema>;

export const ProjectSummaryResponseSchema = z.object({
  orgId: OrgIdSchema,
  projectId: ProjectIdSchema,
  role: RoleSchema,
  providerMode: ProviderModeSchema,
  synthetic: z.boolean(),
});
export type ProjectSummaryResponse = z.infer<typeof ProjectSummaryResponseSchema>;

/** ---- Evidence intake (M1) ---- */
export const OriginKindSchema = z.enum(["observer_report", "official_document", "media", "other"]);
export type OriginKind = z.infer<typeof OriginKindSchema>;
export const MAX_TEXT_CHARS = 200_000;
export const ReportLanguageSchema = z.enum(["en", "pcm", "ha", "yo", "ig", "other"]);
export type ReportLanguage = z.infer<typeof ReportLanguageSchema>;
export const SubmitMetaSchema = z.object({
  pseudonym: z.string().trim().min(1).max(64),
  originKind: OriginKindSchema,
  /** The language the reporter wrote in (a hint for reading the text; the original wording is never translated or replaced). */
  reportLanguage: ReportLanguageSchema.optional(),
  eventTime: z.string().datetime({ offset: true }).nullable().optional(),
});
export type SubmitMeta = z.infer<typeof SubmitMetaSchema>;
export const SubmitTextBodySchema = SubmitMetaSchema.extend({ text: z.string().min(1).max(MAX_TEXT_CHARS) });

export const EvidenceStatusSchema = z.enum(["received", "quarantined", "extracting", "ready", "failed"]);
export const EligibilitySchema = z.enum(["active", "excluded", "withdrawn", "deletion_pending", "deleted"]);
export const JobStatusSchema = z.enum(["queued", "running", "succeeded", "failed", "cancelled"]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const JobSchema = z.object({
  id: z.string(), type: z.string(), status: JobStatusSchema, attempts: z.number().int(),
  errorCode: z.string().nullable(),
});
export type Job = z.infer<typeof JobSchema>;

export const EvidenceSummarySchema = z.object({
  id: z.string(), kind: z.enum(["text", "file"]), mime: z.string(), sizeBytes: z.number().int(),
  status: EvidenceStatusSchema, eligibility: EligibilitySchema, submittedBy: z.string(),
  receivedAt: z.string(), eventTime: z.string().nullable(), sourcePseudonym: z.string(), jobId: z.string().nullable(),
  reportLanguage: ReportLanguageSchema.nullable(),
});
export type EvidenceSummary = z.infer<typeof EvidenceSummarySchema>;

export const EvidenceDetailSchema = EvidenceSummarySchema.extend({
  sha256: z.string(),
  sourceStatus: z.literal("unverified"),
  version: z.number().int(),
  currentRevision: z.object({ id: z.string(), sequence: z.number().int(), text: z.string() }).nullable(),
  job: JobSchema.nullable(),
  /** Claim-proposal job for the current text revision (null until extraction finishes). */
  claimsJob: JobSchema.nullable(),
});
export type EvidenceDetail = z.infer<typeof EvidenceDetailSchema>;

export const SubmitResponseSchema = z.object({ evidenceId: z.string(), jobId: z.string().nullable(), duplicate: z.boolean() });
export type SubmitResponse = z.infer<typeof SubmitResponseSchema>;
export const EvidenceListResponseSchema = z.object({ items: z.array(EvidenceSummarySchema), next_cursor: z.string().nullable() });
export type EvidenceListResponse = z.infer<typeof EvidenceListResponseSchema>;

/** ---- Coverage plan (M2) ---- */
export const PlanBodySchema = z.union([
  z.object({ slots: z.array(z.unknown()).max(1000) }),
  z.object({ csv: z.string().max(400_000) }),
]);
export const PlanCommitBodySchema = z.intersection(PlanBodySchema, z.object({ reason: z.string().trim().min(1).max(500) }));
export const PlanExclusionBodySchema = z.object({ slotKeys: z.array(z.string().regex(/^[a-f0-9]{32}$/)).min(1).max(400), reason: z.string().trim().min(1).max(500) });
export const PlanErrorSchema = z.object({ row: z.number().int(), field: z.string(), message: z.string() });
export const PlanPreviewResponseSchema = z.object({
  valid: z.boolean(), errors: z.array(PlanErrorSchema),
  counts: z.object({ total: z.number().int(), applicable: z.number().int(), notApplicable: z.number().int() }),
});
export type PlanPreviewResponse = z.infer<typeof PlanPreviewResponseSchema>;
export const PlanCommitResponseSchema = z.object({ planVersionId: z.string(), version: z.number().int(), counts: PlanPreviewResponseSchema.shape.counts });
export type PlanCommitResponse = z.infer<typeof PlanCommitResponseSchema>;

export const StateCoverageSchema = z.object({
  state: z.string(), code: z.string(), inPlan: z.boolean(), hidden: z.boolean(),
  applicable: z.number().int().nullable(), received: z.number().int().nullable(),
});
export type StateCoverageValue = z.infer<typeof StateCoverageSchema>;
export const CoverageResponseSchema = z.object({
  planVersion: z.number().int().nullable(),
  planReason: z.string().nullable(),
  eventTypeFilter: z.string().nullable(),
  denominatorLabel: z.string(),
  applicable: z.number().int(), received: z.number().int(),
  percent: z.number().nullable(), notAvailableReason: z.string().nullable(),
  missing: z.array(z.object({ key: z.string(), locationCode: z.string(), label: z.string(), eventType: z.string(), startsAt: z.string(), endsAt: z.string() })),
  notApplicable: z.array(z.object({ key: z.string(), locationCode: z.string(), eventType: z.string(), reason: z.string() })),
  locations: z.object({ applicable: z.number().int(), withObservation: z.number().int(), label: z.string() }),
  confirmedObservations: z.number().int(), unmatchedObservations: z.number().int(),
  byState: z.array(StateCoverageSchema), byStateUnassigned: z.number().int(), byStateMinGroup: z.number().int(),
  note: z.string(),
});
export type CoverageResponse = z.infer<typeof CoverageResponseSchema>;

/** ---- Claims (M2) ---- */
export const ClaimStateSchema = z.enum(["proposed", "accepted", "rejected", "superseded"]);
export const ClaimSchema = z.object({
  id: z.string(), evidenceId: z.string(), revisionId: z.string(), state: ClaimStateSchema, version: z.number().int(),
  proposition: z.string(), quote: z.string(), span: SpanSchema, structured: StructuredClaimSchema,
  /** Who decided and why; absent while proposed. */
  decidedBy: z.string().nullable(), reason: z.string().nullable(),
});
export type Claim = z.infer<typeof ClaimSchema>;
export const ClaimListResponseSchema = z.object({ items: z.array(ClaimSchema) });
export type ClaimListResponse = z.infer<typeof ClaimListResponseSchema>;
export const ClaimReviewBodySchema = z.object({
  decision: z.enum(["confirmed", "rejected"]),
  corrected: StructuredClaimSchema.optional(),
  reason: z.string().trim().max(500).optional(),
  expectedVersion: z.number().int().min(1),
});
export const RevisionBodySchema = z.object({
  correctedText: z.string().min(1).max(MAX_TEXT_CHARS),
  reason: z.string().trim().min(1).max(500),
  expectedVersion: z.number().int().min(1),
});

/** ---- Relationships (M3) ---- */
export const RelationshipKindSchema = z.enum(["possible_duplicate", "shared_origin", "possible_contradiction", "corroborates"]);
export const RelationshipStateSchema = z.enum(["proposed", "accepted", "rejected"]);
export const RelationshipSchema = z.object({
  id: z.string(), kind: RelationshipKindSchema, state: RelationshipStateSchema, version: z.number().int(),
  leftClaimId: z.string(), rightClaimId: z.string(), leftEvidenceId: z.string(), rightEvidenceId: z.string(),
  leftQuote: z.string(), rightQuote: z.string(), reason: z.string(),
  /** Wording overlap, a ranking signal only. Never a probability, never proof of common origin. */
  similarity: z.number().nullable(),
  /** True when a cited claim was superseded/rejected or its evidence is no longer active; such suggestions cannot be decided. */
  stale: z.boolean(),
  /** Always "not_established": accepting a relationship never certifies that sources are independent or dependent. */
  independence: z.literal("not_established"),
  decidedBy: z.string().nullable(), decisionReason: z.string().nullable(),
});
export type Relationship = z.infer<typeof RelationshipSchema>;
export const RelationshipListResponseSchema = z.object({ items: z.array(RelationshipSchema), note: z.string() });
export type RelationshipListResponse = z.infer<typeof RelationshipListResponseSchema>;
export const RelationshipReviewBodySchema = z.object({
  decision: z.enum(["accepted", "rejected"]), reason: z.string().trim().max(500).optional(), expectedVersion: z.number().int().min(1),
});
export const AnalyseResponseSchema = z.object({ jobId: z.string() });

/** ---- Verification tasks (M3) ---- */
export const TaskStatusSchema = z.enum(["open", "in_progress", "resolution_pending", "resolved", "cancelled"]);
export const TaskSchema = z.object({
  id: z.string(), title: z.string(), description: z.string().nullable(), status: TaskStatusSchema, version: z.number().int(),
  assigneeId: z.string().nullable(), dueAt: z.string().nullable(), resolution: z.string().nullable(),
  /** Evidence links visible to the viewer; contributors only see links to their own submissions. */
  evidenceIds: z.array(z.string()), relationshipId: z.string().nullable(), createdBy: z.string(), createdAt: z.string(),
});
export type Task = z.infer<typeof TaskSchema>;
export const TaskListResponseSchema = z.object({ items: z.array(TaskSchema) });
export type TaskListResponse = z.infer<typeof TaskListResponseSchema>;
export const TaskCreateBodySchema = z.object({
  title: z.string().trim().min(1).max(200), description: z.string().trim().max(2000).optional(),
  assigneeId: z.string().min(1).max(128).optional(), dueAt: z.string().datetime({ offset: true }).optional(),
  evidenceIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)).max(20).optional(),
  relationshipId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
});
export const TaskPatchBodySchema = z.object({
  expectedVersion: z.number().int().min(1),
  status: TaskStatusSchema.optional(), resolution: z.string().max(2000).optional(),
  assigneeId: z.string().min(1).max(128).nullable().optional(), reason: z.string().trim().max(500).optional(),
  evidenceIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)).max(20).optional(), claimsNewObservation: z.boolean().optional(),
});

/** ---- Evidence eligibility (M3) ---- */
export const EligibilityChangeBodySchema = z.object({
  eligibility: z.enum(["active", "excluded", "withdrawn"]), reason: z.string().trim().min(1).max(500), expectedVersion: z.number().int().min(1),
});

/** ---- Conclusion checking (M4) ---- */
export const LabelSchema = z.enum(["supported", "contradicted", "mixed", "insufficient", "out_of_scope"]);
export type LabelValue = z.infer<typeof LabelSchema>;

/** Explicit scope defaults for a conclusion. Dates and UTC offsets are never guessed. */
export const ConclusionScopeSchema = z.object({
  planVersionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional(),
  eventType: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).optional(),
  referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  utcOffset: z.string().regex(/^[+-]\d{2}:\d{2}$/),
  onTimeBy: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  cutoff: z.string().datetime({ offset: true }).optional(),
});
export type ConclusionScope = z.infer<typeof ConclusionScopeSchema>;

export const AtomScopeSchema = z.object({
  quantifier: z.enum(["all", "listed", "any"]),
  locations: z.array(z.string().regex(/^[A-Za-z0-9._-]{1,64}$/)).max(400).nullable(),
  eventType: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  timeRule: z.object({ op: z.enum(["at", "not_after", "not_before"]), ms: z.number().int() }).nullable(),
  statedCount: z.number().int().min(0).max(100000).nullable(),
});
export type AtomScopeValue = z.infer<typeof AtomScopeSchema>;

export const SplitOutputSchema = z.object({
  providerMode: ProviderModeSchema, promptVersion: z.string(), model: z.string(),
  atoms: z.array(z.object({ text: z.string().trim().min(1).max(500), scope: AtomScopeSchema.nullable() })).min(1).max(12),
});
export type SplitOutput = z.infer<typeof SplitOutputSchema>;

export const CitationSchema = z.object({ revisionId: z.string().min(1), start: z.number().int().min(0), end: z.number().int().min(1), quote: z.string().min(1) });
export type CitationValue = z.infer<typeof CitationSchema>;
export const AssessOutputSchema = z.object({
  providerMode: ProviderModeSchema, promptVersion: z.string(), model: z.string(),
  label: LabelSchema, rationale: z.string().trim().min(1).max(2000), citations: z.array(CitationSchema).max(60),
}).strict();
export type AssessOutput = z.infer<typeof AssessOutputSchema>;

export const ConclusionSchema = z.object({
  id: z.string(), title: z.string(), draftText: z.string(), scope: ConclusionScopeSchema, version: z.number().int(),
  createdBy: z.string(), createdAt: z.string(), latestAssessmentId: z.string().nullable(),
});
export type Conclusion = z.infer<typeof ConclusionSchema>;
export const ConclusionListResponseSchema = z.object({ items: z.array(ConclusionSchema) });
export const ConclusionCreateBodySchema = z.object({ title: z.string().trim().min(1).max(200), draftText: z.string().trim().min(1).max(2000), scope: ConclusionScopeSchema });
export const ConclusionPatchBodySchema = z.object({
  expectedVersion: z.number().int().min(1), title: z.string().trim().min(1).max(200).optional(),
  draftText: z.string().trim().min(1).max(2000).optional(), scope: ConclusionScopeSchema.optional(),
});
export const AssessBodySchema = z.object({ expectedVersion: z.number().int().min(1) });

export const AssessmentClaimSchema = z.object({
  text: z.string(), label: LabelSchema, aiLabel: LabelSchema.nullable(), overridden: z.boolean(),
  rationale: z.string(), notes: z.array(z.string()), scope: AtomScopeSchema.nullable(),
  facts: z.object({ universe: z.number().int(), supported: z.number().int(), opposed: z.number().int(), conflicted: z.number().int(), missing: z.number().int() }).nullable(),
  citations: z.array(CitationSchema), limitations: z.array(z.string()),
});
export type AssessmentClaim = z.infer<typeof AssessmentClaimSchema>;
export const DecisionSchema = z.object({
  version: z.number().int(), action: z.enum(["accept", "revise", "reject"]),
  finalLabels: z.array(z.object({ claimIndex: z.number().int(), label: LabelSchema })), reason: z.string().nullable(), actorId: z.string(), at: z.string(),
});
export const AssessmentSchema = z.object({
  id: z.string(), conclusionId: z.string(), conclusionVersion: z.number().int(), draftText: z.string(),
  snapshotId: z.string(), snapshotSha256: z.string(), snapshot: z.object({ planVersion: z.number().int().nullable(), observationCount: z.number().int(), cutoff: z.string().nullable() }),
  runStatus: z.enum(["queued", "running", "succeeded", "failed"]), jobId: z.string(), errorCode: z.string().nullable(),
  claims: z.array(AssessmentClaimSchema), limitations: z.array(z.string()),
  provider: z.object({ mode: ProviderModeSchema, model: z.string(), promptVersion: z.string() }).nullable(),
  freshness: z.enum(["fresh", "stale", "invalidated"]), freshnessReasons: z.array(z.string()),
  reviewState: z.enum(["proposed", "accepted", "revised", "rejected"]), reviewVersion: z.number().int(),
  decisions: z.array(DecisionSchema), createdAt: z.string(),
  /** Always present: a label is a suggestion about the submitted evidence only. */
  notice: z.string(),
});
export type Assessment = z.infer<typeof AssessmentSchema>;
export const AssessResponseSchema = z.object({ assessmentId: z.string(), snapshotId: z.string(), jobId: z.string(), status: z.literal("queued") });
export const AssessmentReviewBodySchema = z.object({
  action: z.enum(["accept", "revise", "reject"]),
  finalLabels: z.array(z.object({ claimIndex: z.number().int().min(0).max(11), label: LabelSchema })).max(12).optional(),
  reason: z.string().trim().max(500).optional(), expectedVersion: z.number().int().min(1),
});

/** ---- Reviewed exports (M5) ---- */
export const ExportFormatSchema = z.enum(["markdown", "json"]);
export const ExportStatusSchema = z.enum(["queued", "building", "ready", "failed", "invalidated"]);
export const ExportSchema = z.object({
  id: z.string(), assessmentId: z.string(), format: ExportFormatSchema, status: ExportStatusSchema, decisionVersion: z.number().int(),
  snapshotId: z.string(), createdBy: z.string(), createdAt: z.string(), jobId: z.string(),
  sha256: z.string().nullable(), sizeBytes: z.number().int().nullable(), errorCode: z.string().nullable(),
  invalidatedAt: z.string().nullable(), invalidationReason: z.string().nullable(),
  /** True only while the export is ready AND its source assessment is still valid. Re-checked on every read. */
  downloadable: z.boolean(),
  /** Always shown with an export: downloaded copies cannot be recalled. */
  note: z.string(),
});
export type ExportRecord = z.infer<typeof ExportSchema>;
export const ExportListResponseSchema = z.object({ items: z.array(ExportSchema) });
export const ExportCreateBodySchema = z.object({
  assessmentId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), format: ExportFormatSchema, expectedVersion: z.number().int().min(1),
  /** Must be true to export quotes that look like they name a person or contain a phone number or email. */
  acknowledgePersonalData: z.boolean().optional(),
});
export const ExportCreateResponseSchema = z.object({ exportId: z.string(), jobId: z.string(), status: z.literal("queued") });

/** ---- Permanent deletion (M7) ---- */
export const DeletionRequestBodySchema = z.object({
  reason: z.string().trim().min(1).max(500), expectedVersion: z.number().int().min(1), confirmation: z.string().min(1).max(64),
});
export const PurgeCountsSchema = z.object({
  revisions: z.number().int(), claims: z.number().int(), claimRevisions: z.number().int(), relationships: z.number().int(), assessmentsRedacted: z.number().int(),
  snapshotsRedacted: z.number().int(), exportsPurged: z.number().int(), tasksUnlinked: z.number().int(), receipts: z.number().int(), blobsDeleted: z.number().int(),
});
export const DeletionViewSchema = z.object({
  id: z.string(), evidenceId: z.string(), status: z.enum(["queued", "running", "done", "failed"]), requestedBy: z.string(), requestedAt: z.string(),
  purgedAt: z.string().nullable(), reason: z.string(), counts: PurgeCountsSchema.nullable(), errorCode: z.string().nullable(),
});
export type DeletionView = z.infer<typeof DeletionViewSchema>;
export const DeletionListResponseSchema = z.object({ items: z.array(DeletionViewSchema) });
export const DeletionRequestResponseSchema = z.object({ deletionId: z.string(), jobId: z.string() });

/** ---- Membership management (M7) ---- */
export const MemberSchema = z.object({
  uid: z.string(), email: z.string().nullable(), role: RoleSchema, active: z.boolean(), version: z.number().int(), createdAt: z.string().nullable(),
});
export type Member = z.infer<typeof MemberSchema>;
export const MemberListResponseSchema = z.object({ items: z.array(MemberSchema) });
export const AssignableSchema = z.object({ id: z.string(), label: z.string(), role: RoleSchema });
export type Assignable = z.infer<typeof AssignableSchema>;
export const AssignableListResponseSchema = z.object({ items: z.array(AssignableSchema) });
export const MemberAddBodySchema = z.object({ email: z.string().trim().email().max(254), role: RoleSchema });
export const MemberChangeBodySchema = z.object({ role: RoleSchema, expectedVersion: z.number().int().min(1) });
export const MemberRevokeBodySchema = z.object({ expectedVersion: z.number().int().min(1) });

/** Audit list: metadata is intentionally omitted from the response (no protected content). */
export const AuditListResponseSchema = z.object({
  items: z.array(z.object({
    sequence: z.number().int(), actorId: z.string().nullable(), action: z.string(), entityId: z.string(),
    at: z.string(), eventHash: z.string(), prevHash: z.string(),
  })),
  next_cursor: z.string().nullable(),
});
export type AuditListResponse = z.infer<typeof AuditListResponseSchema>;

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.enum([
      "unauthenticated", "forbidden", "not_found", "invalid_request", "conflict", "payload_too_large",
      "unsupported_media_type", "rate_limited", "idempotency_key_required", "unprocessable", "precondition_required",
    ]),
    message: z.string(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** ---- Incident triage (H1): the AI suggests a category and severity; a person decides ---- */
export const TRIAGE_CATEGORIES = ["logistics_delay", "positive_practice", "intimidation", "information_gap", "accessibility_barrier", "equipment_failure", "queue_management", "other"] as const;
export const TriageCategorySchema = z.enum(TRIAGE_CATEGORIES);
export type TriageCategory = z.infer<typeof TriageCategorySchema>;
export const TriageSeveritySchema = z.number().int().min(0).max(4);
export const TriageOutputSchema = z.object({
  providerMode: ProviderModeSchema, promptVersion: z.string(), model: z.string(),
  category: TriageCategorySchema, severity: TriageSeveritySchema, rationale: z.string().trim().min(1).max(500),
}).strict();
export type TriageOutput = z.infer<typeof TriageOutputSchema>;
export const TriageStateSchema = z.enum(["proposed", "confirmed", "changed", "rejected"]);
export const TriageSchema = z.object({
  evidenceId: z.string(), version: z.number().int(), state: TriageStateSchema,
  suggestion: z.object({ category: TriageCategorySchema, severity: TriageSeveritySchema, rationale: z.string(), providerMode: ProviderModeSchema, model: z.string(), promptVersion: z.string() }),
  final: z.object({ category: TriageCategorySchema, severity: TriageSeveritySchema }).nullable(),
  reason: z.string().nullable(), decidedBy: z.string().nullable(),
  personalData: z.object({ names: z.boolean(), phones: z.boolean(), emails: z.boolean() }),
  excerpt: z.string(),
});
export type Triage = z.infer<typeof TriageSchema>;
export const TriageReviewBodySchema = z.object({
  decision: z.enum(["confirmed", "changed", "rejected"]),
  category: TriageCategorySchema.optional(), severity: TriageSeveritySchema.optional(),
  reason: z.string().trim().max(500).optional(), expectedVersion: z.number().int().min(1),
});
export const TriageSummarySchema = z.object({
  minGroupSize: z.number().int(),
  rows: z.array(z.object({ category: TriageCategorySchema, total: z.number().int().nullable(), bySeverity: z.array(z.number().int().nullable()) })),
  note: z.string(),
});
export const TriageListResponseSchema = z.object({ items: z.array(TriageSchema), summary: TriageSummarySchema });
export type TriageListResponse = z.infer<typeof TriageListResponseSchema>;

/** ---- Problem reports and complaints (R8): a person can say a result is wrong or harmful; a named human role answers ---- */
export const ComplaintKindSchema = z.enum(["wrong_result", "harmful_or_private", "translation", "bug", "other"]);
export const ComplaintSubjectTypeSchema = z.enum(["evidence", "triage", "assessment", "translation", "screen"]);
export const ComplaintStateSchema = z.enum(["open", "in_review", "resolved", "not_actionable"]);
export const ComplaintCreateBodySchema = z.object({
  kind: ComplaintKindSchema,
  message: z.string().trim().min(1).max(1000),
  subjectType: ComplaintSubjectTypeSchema.optional(),
  /** Id of the report, suggestion or assessment the problem is about, when the person knows it. */
  subjectId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional(),
});
export const ComplaintSchema = z.object({
  id: z.string(), kind: ComplaintKindSchema, state: ComplaintStateSchema, version: z.number().int(),
  message: z.string(), subjectType: ComplaintSubjectTypeSchema.nullable(), subjectId: z.string().nullable(),
  createdAt: z.string(), mine: z.boolean(),
  /** The role that answers problem reports. Always a person; the system never closes one by itself. */
  ownerRole: z.literal("reviewer"),
  handledBy: z.string().nullable(), decisionReason: z.string().nullable(), decidedAt: z.string().nullable(),
});
export type Complaint = z.infer<typeof ComplaintSchema>;
export const ComplaintUpdateBodySchema = z.object({
  action: z.enum(["take", "resolve", "not_actionable"]),
  reason: z.string().trim().max(500).optional(),
  expectedVersion: z.number().int().min(1),
});
export const ComplaintListResponseSchema = z.object({ items: z.array(ComplaintSchema), canManage: z.boolean() });
export type ComplaintListResponse = z.infer<typeof ComplaintListResponseSchema>;
export * from "./states.js";
