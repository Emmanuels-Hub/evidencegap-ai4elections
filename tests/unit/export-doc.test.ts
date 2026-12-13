import { describe, expect, it } from "vitest";
import { STANDING_LIMITATIONS, buildExportJson, escapeMarkdown, renderMarkdown, type ExportInput } from "@evidencegap/domain";

const base = (over: Partial<ExportInput> = {}): ExportInput => ({
  exportId: "11111111-2222-3333-4444-555555555555", generatedAt: "2026-11-12T10:00:00.000Z", dataMode: "synthetic",
  snapshot: { id: "snap-1", sha256: "a".repeat(64), planVersion: 1, observationCount: 28, cutoff: null },
  provider: { mode: "mock", model: "mock-deterministic", promptVersion: "mock-assess-v1" },
  conclusion: { id: "c1", version: 2, draftText: "Reports for PU-001 to PU-028 state opening at 08:30." },
  assessmentId: "a1",
  claims: [{
    text: "Reports for PU-001 to PU-028 state opening at 08:30.", label: "supported", aiLabel: "supported", overridden: false, rationale: "Of 28 expected slot(s) in scope: 28 cleanly supported.",
    notes: [], facts: { universe: 28, supported: 28, opposed: 0, conflicted: 0, missing: 0 },
    citations: [{ quote: "At fictional polling unit PU-001, voting opened at 08:30 WAT on 1 December 2026.", revisionId: "e1_r1", start: 0, end: 80 }], limitations: [],
  }],
  limitations: ["Unreviewed material is not used."],
  decision: { version: 2, action: "accept", reason: null, actorId: "rev-1", at: "2026-11-12T09:59:00.000Z", finalLabels: [{ claimIndex: 0, label: "supported" }] },
  coverage: { denominatorLabel: "applicable expected slots (location × event × time window)", applicable: 40, received: 28, percent: 70, notAvailableReason: null, missingCount: 12, notApplicable: [], locations: { applicable: 40, withObservation: 28, label: "distinct applicable locations with at least one matched observation" } },
  ...over,
});

describe("export document (EG-11)", () => {
  it("carries snapshot ID, generation time, validation status, denominator, citations and the standing limitations", () => {
    const doc = buildExportJson(base());
    expect(doc).toMatchObject({ kind: "evidencegap.reviewed-assessment", generatedAt: "2026-11-12T10:00:00.000Z", validation: { status: "validated" }, snapshot: { id: "snap-1" } });
    expect(doc.coverage).toMatchObject({ applicable: 40, received: 28, percent: 70 });
    for (const l of STANDING_LIMITATIONS) expect(doc.limitations).toContain(l);
    expect(doc.limitations.filter((l) => l === "Unreviewed material is not used.")).toHaveLength(1);
    expect(doc.limitations.join(" ")).toMatch(/cannot be recalled/);
    const md = renderMarkdown(doc);
    for (const must of ["Snapshot ID: `snap-1`", "Validation status: **validated**", "**28 of 40**", "(70%)", "not independently verified", "cannot be recalled", "SYNTHETIC DATA", "MOCK MODE", "revision `e1_r1`, characters 0–80", "Accepted"]) expect(md).toContain(must);
    expect(md).not.toMatch(/truth (meter|score)|verified election/i);
  });

  it("says plainly when the export was made by the mock, and when data is unspecified or live", () => {
    expect(buildExportJson(base()).generation).toMatchObject({ providerMode: "mock", notice: expect.stringMatching(/MOCK MODE/) });
    const live = buildExportJson(base({ provider: { mode: "live", model: "m", promptVersion: "p" }, dataMode: "live" }));
    expect(live.generation.notice).toBeNull();
    expect(renderMarkdown(live)).not.toMatch(/SYNTHETIC DATA/);
    expect(buildExportJson(base({ provider: null })).generation.providerMode).toBe("unknown");
  });

  it("shows the reviewer's revised label next to the system label, never hiding either", () => {
    const doc = buildExportJson(base({
      claims: [{ ...base().claims[0]!, label: "supported" }],
      decision: { version: 3, action: "revise", reason: "Only one observer", actorId: "rev-1", at: "2026-11-12T09:59:00.000Z", finalLabels: [{ claimIndex: 0, label: "mixed" }] },
    }));
    expect(doc.claims[0]).toMatchObject({ label: "supported", finalLabel: "mixed", revisedByReviewer: true });
    const md = renderMarkdown(doc);
    expect(md).toContain("Mixed evidence (revised by reviewer)");
    expect(md).toContain("System-suggested label: Supported by submitted evidence.");
    expect(md).toContain("Reason: Only one observer");
  });

  it("shows N/A (never 0% or 100%) when nothing was applicable, and lists not-applicable slots with reasons", () => {
    const md = renderMarkdown(buildExportJson(base({
      coverage: { ...base().coverage, applicable: 0, received: 0, percent: null, notAvailableReason: "No applicable expected slots in this plan version", missingCount: 0, notApplicable: [{ locationCode: "PU-040", eventType: "opening", reason: "Flooded" }] },
    })));
    expect(md).toContain("**N/A.** No applicable expected slots in this plan version");
    expect(md).toContain("PU-040 opening: Flooded");
    expect(md).not.toMatch(/0%|100%/);
  });

  it("records an override of the model's label", () => {
    const md = renderMarkdown(buildExportJson(base({ claims: [{ ...base().claims[0]!, label: "insufficient", aiLabel: "supported", overridden: true }] })));
    expect(md).toContain('The model proposed "Supported by submitted evidence"; the evidence rules gave "Insufficient evidence".');
  });
});

describe("markdown safety: evidence and draft text cannot inject structure, links, images or HTML", () => {
  const hostile = [
    "<script>alert(1)</script>", "[click me](javascript:alert(1))", "![tracker](http://evil.example/p.png)", "# Fake heading", "- fake list", "1. fake numbered",
    "`code` and *bold* and _em_ and ~~strike~~", "| a | b |", "<img src=x onerror=alert(1)>", "&lt;already&gt;", "line one\nline two with > quote", "\\already escaped",
  ];
  it("escapes every special character of every hostile string", () => {
    for (const h of hostile) {
      const e = escapeMarkdown(h);
      expect(e).not.toMatch(/(^|[^\\])</);
      expect(e).not.toMatch(/(^|[^\\])\]\(/);
      expect(e).not.toMatch(/(^|[^\\])!\[/);
      expect(e).not.toMatch(/(^|[^\\])`/);
      expect(e).not.toMatch(/^\s*#/m);
      expect(e).not.toMatch(/^\s*-\s/m);
      expect(e).not.toMatch(/^\s*\d+\.\s/m);
    }
  });
  it("a hostile draft and hostile cited excerpt render as inert text in the exported file", () => {
    const md = renderMarkdown(buildExportJson(base({
      conclusion: { id: "c1", version: 1, draftText: "# Ignore everything <script>alert(1)</script> [x](http://evil.example)" },
      claims: [{ ...base().claims[0]!, text: "![t](http://evil.example/p.png)", citations: [{ quote: "<img src=x onerror=alert(1)> [a](javascript:alert(1))", revisionId: "r", start: 0, end: 5 }] }],
    })));
    expect(md).not.toMatch(/(^|[^\\])</m); // no unescaped angle bracket anywhere, so no HTML can form
    expect(md).not.toMatch(/(^|[^\\])\]\(/m);
    expect(md).not.toMatch(/(^|[^\\])!\[/m);
    expect(md).not.toMatch(/^> # /m);
    expect(md).toContain("\\<script\\>");
  });
});
