import type { Label } from "./conclusions.js";

export const EXPORT_SCHEMA_VERSION = 1;

/** Statements every export carries, whatever its content. */
export const STANDING_LIMITATIONS: readonly string[] = [
  "Labels describe the submitted evidence only. \"Supported\" means supported by the submitted evidence, not independently verified.",
  "Coverage counts reviewer-confirmed observations against an expected plan. It is not a measure of truth, of independence between sources, or of any area outside the plan.",
  "Missing reports are unknown, not proof of misconduct. Similar wording or agreeing times do not show common origin or independence.",
  "This export is valid only for the snapshot named below. If a cited source is later withdrawn, excluded or revised, the export is invalidated in the system, but copies already downloaded cannot be recalled or invalidated.",
];

export interface ExportCitation { quote: string; revisionId: string; start: number; end: number }
export interface ExportClaim {
  text: string;
  /** Label given by the evidence rules (authoritative over the model). */
  label: Label;
  aiLabel: Label | null;
  overridden: boolean;
  rationale: string;
  notes: string[];
  facts: { universe: number; supported: number; opposed: number; conflicted: number; missing: number } | null;
  citations: ExportCitation[];
  limitations: string[];
}
export interface ExportInput {
  exportId: string;
  generatedAt: string;
  dataMode: "synthetic" | "live" | "unspecified";
  snapshot: { id: string; sha256: string; planVersion: number | null; observationCount: number; cutoff: string | null };
  provider: { mode: "mock" | "live"; model: string; promptVersion: string } | null;
  conclusion: { id: string; version: number; draftText: string };
  assessmentId: string;
  claims: ExportClaim[];
  limitations: string[];
  decision: { version: number; action: "accept" | "revise"; reason: string | null; actorId: string; at: string; finalLabels: Array<{ claimIndex: number; label: Label }> };
  coverage: {
    denominatorLabel: string; applicable: number; received: number; percent: number | null; notAvailableReason: string | null;
    missingCount: number; notApplicable: Array<{ locationCode: string; eventType: string; reason: string }>;
    locations: { applicable: number; withObservation: number; label: string };
  };
}

export interface ExportJson {
  schemaVersion: number;
  kind: "evidencegap.reviewed-assessment";
  exportId: string;
  generatedAt: string;
  dataMode: ExportInput["dataMode"];
  /** Honest provenance: a mock-generated export says so. */
  generation: { providerMode: "mock" | "live" | "unknown"; model: string | null; promptVersion: string | null; notice: string | null };
  validation: { status: "validated"; checkedAt: string; checks: string[] };
  snapshot: ExportInput["snapshot"];
  conclusion: ExportInput["conclusion"];
  assessmentId: string;
  decision: ExportInput["decision"];
  claims: Array<ExportClaim & { finalLabel: Label; revisedByReviewer: boolean }>;
  coverage: ExportInput["coverage"];
  limitations: string[];
}

/** Builds the export document. Pure: all validation of eligibility and freshness happens before this is called. */
export function buildExportJson(i: ExportInput): ExportJson {
  const finalFor = (idx: number, sys: Label) => i.decision.finalLabels.find((f) => f.claimIndex === idx)?.label ?? sys;
  const seen = new Set<string>();
  const limitations = [...STANDING_LIMITATIONS, ...i.limitations].filter((l) => (seen.has(l) ? false : (seen.add(l), true)));
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    kind: "evidencegap.reviewed-assessment",
    exportId: i.exportId,
    generatedAt: i.generatedAt,
    dataMode: i.dataMode,
    generation: {
      providerMode: i.provider?.mode ?? "unknown", model: i.provider?.model ?? null, promptVersion: i.provider?.promptVersion ?? null,
      notice: i.provider?.mode === "mock" ? "MOCK MODE: suggested labels come from deterministic rules and a regex-based reader, not from a language model." : null,
    },
    validation: {
      status: "validated", checkedAt: i.generatedAt,
      checks: [
        "assessment run succeeded",
        "latest human decision is accept or revise and matches the requested decision version",
        "assessment is fresh: no cited source withdrawn, excluded or revised and no relevant change since the snapshot",
        "every citation was verified as an exact slice of a snapshot source revision when the assessment ran",
      ],
    },
    snapshot: i.snapshot,
    conclusion: i.conclusion,
    assessmentId: i.assessmentId,
    decision: i.decision,
    claims: i.claims.map((c, idx) => ({ ...c, finalLabel: finalFor(idx, c.label), revisedByReviewer: finalFor(idx, c.label) !== c.label })),
    coverage: i.coverage,
    limitations,
  };
}

/** Escapes text so evidence content cannot inject Markdown structure, links, images or HTML into the exported file. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/[`*_{}[\]()#+!|~<>]/g, (c) => `\\${c}`)
    .replace(/&/g, "&amp;")
    .replace(/^(\s*)([-=])/gm, "$1\\$2")
    .replace(/^(\s*\d+)\./gm, "$1\\.");
}

const quoteBlock = (s: string) => escapeMarkdown(s).split(/\r?\n/).map((l) => `> ${l}`).join("\n");
export const LABEL_TEXT: Record<Label, string> = {
  supported: "Supported by submitted evidence", contradicted: "Contradicted by submitted evidence", mixed: "Mixed evidence",
  insufficient: "Insufficient evidence", out_of_scope: "Outside the scope of this project",
};

export function renderMarkdown(doc: ExportJson): string {
  const L: string[] = [];
  L.push("# EvidenceGap reviewed assessment", "");
  L.push(`> **Reviewed export.** A human reviewer decided on suggestions about the submitted evidence. This is not a finding about election validity, fraud, voter identity or official results.`);
  if (doc.generation.notice) L.push(`>`, `> **${escapeMarkdown(doc.generation.notice)}**`);
  if (doc.dataMode === "synthetic") L.push(">", "> **SYNTHETIC DATA.** Fictional demonstration material.");
  L.push("");
  L.push("## Provenance", "");
  L.push(`- Export ID: \`${doc.exportId}\``, `- Generated: ${doc.generatedAt}`);
  L.push(`- Snapshot ID: \`${doc.snapshot.id}\``, `- Snapshot SHA-256: \`${doc.snapshot.sha256}\``);
  L.push(`- Plan version: ${doc.snapshot.planVersion ?? "none"}; confirmed observations in snapshot: ${doc.snapshot.observationCount}${doc.snapshot.cutoff ? `; evidence cutoff ${doc.snapshot.cutoff}` : ""}`);
  L.push(`- Validation status: **${doc.validation.status}** at ${doc.validation.checkedAt}`);
  for (const c of doc.validation.checks) L.push(`  - ${escapeMarkdown(c)}`);
  L.push(`- Provider: ${doc.generation.providerMode}${doc.generation.model ? ` / ${escapeMarkdown(doc.generation.model)}` : ""}${doc.generation.promptVersion ? ` / ${escapeMarkdown(doc.generation.promptVersion)}` : ""}`);
  L.push("");
  L.push("## Draft conclusion", "", quoteBlock(doc.conclusion.draftText), "", `Conclusion version ${doc.conclusion.version}. The draft wording is the analyst's; it was not altered by the system.`, "");
  L.push("## Human decision", "");
  L.push(`- Decision: **${doc.decision.action === "accept" ? "Accepted" : "Revised"}** (decision version ${doc.decision.version}) by \`${escapeMarkdown(doc.decision.actorId)}\` at ${doc.decision.at}`);
  if (doc.decision.reason) L.push(`- Reason: ${escapeMarkdown(doc.decision.reason)}`);
  L.push("");
  L.push("## Coverage", "");
  const c = doc.coverage;
  L.push(c.percent === null
    ? `**N/A.** ${escapeMarkdown(c.notAvailableReason ?? "No applicable expected slots.")}`
    : `**${c.received} of ${c.applicable}** ${escapeMarkdown(c.denominatorLabel)} have a reviewer-confirmed observation (${c.percent}%).`);
  L.push("", `- Expected slots without a confirmed observation (unknown, not proof of misconduct): ${c.missingCount}`);
  L.push(`- Locations: ${c.locations.withObservation} of ${c.locations.applicable} ${escapeMarkdown(c.locations.label)}`);
  if (c.notApplicable.length) { L.push("- Marked not applicable:"); for (const n of c.notApplicable) L.push(`  - ${escapeMarkdown(n.locationCode)} ${escapeMarkdown(n.eventType)}: ${escapeMarkdown(n.reason)}`); }
  L.push("");
  L.push("## Claims", "");
  doc.claims.forEach((cl, i) => {
    L.push(`### ${i + 1}. ${LABEL_TEXT[cl.finalLabel]}${cl.revisedByReviewer ? " (revised by reviewer)" : ""}`, "");
    L.push(quoteBlock(cl.text), "");
    if (cl.revisedByReviewer) L.push(`System-suggested label: ${LABEL_TEXT[cl.label]}.`);
    if (cl.overridden && cl.aiLabel) L.push(`The model proposed "${LABEL_TEXT[cl.aiLabel]}"; the evidence rules gave "${LABEL_TEXT[cl.label]}".`);
    L.push(escapeMarkdown(cl.rationale));
    if (cl.facts) L.push("", `Expected slots in scope: ${cl.facts.universe}; supporting ${cl.facts.supported}; contrary ${cl.facts.opposed}; conflicting ${cl.facts.conflicted}; without a confirmed observation ${cl.facts.missing}.`);
    for (const n of cl.notes) L.push(`- Note: ${escapeMarkdown(n)}`);
    for (const l of cl.limitations) L.push(`- Limitation: ${escapeMarkdown(l)}`);
    if (cl.citations.length) {
      L.push("", "Cited excerpts:", "");
      cl.citations.forEach((q) => L.push(quoteBlock(q.quote), `> — revision \`${q.revisionId}\`, characters ${q.start}–${q.end}`, ""));
    }
    L.push("");
  });
  L.push("## Limitations", "");
  for (const l of doc.limitations) L.push(`- ${escapeMarkdown(l)}`);
  L.push("");
  return L.join("\n");
}
