import { describe, expect, it } from "vitest";
import { getExportDownload, getExportHandler, getExports, postExport } from "../../apps/functions/src/http/m5Handlers";
import { listAudit } from "../../apps/functions/src/http/handlers";
import { postEligibility } from "../../apps/functions/src/http/m3Handlers";
import { evidencePath } from "../../apps/functions/src/services/evidence";
import { SCOPE } from "../helpers/memory";
import {
  acceptedAssessment, assessText, bearer, body, drain, getA, json, key, review, submit, withdrawCited, world, confirmAll, type A, type World,
} from "../helpers/flow";

type X = { id: string; status: string; downloadable: boolean; invalidationReason: string | null; sha256: string | null; sizeBytes: number | null; decisionVersion: number; note: string };
const request = (w: World, who: string, b: object, k: string | null = key("exp")) => postExport(w.deps, bearer(who), "o1", "p1", json(b), k ?? undefined); // null = send no Idempotency-Key
const exportOf = async (w: World, a: A, format: "markdown" | "json" = "markdown", version = a.reviewVersion) => {
  const r = await request(w, "rev", { assessmentId: a.id, format, expectedVersion: version });
  return { r, id: body<{ exportId: string }>(r).exportId };
};
const getX = async (w: World, id: string) => body<X>(await getExportHandler(w.deps, bearer("rev"), "o1", "p1", id));
const download = (w: World, id: string, who = "rev") => getExportDownload(w.deps, bearer(who), "o1", "p1", id);
const text = (r: { file?: { bytes: Uint8Array } }) => new TextDecoder().decode(r.file!.bytes);
const auditActions = async (w: World) => {
  let all: string[] = [];
  for (let cursor: string | undefined; ;) {
    const page = body<{ items: Array<{ action: string }>; next_cursor: string | null }>(await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100", cursor }));
    all = all.concat(page.items.map((i) => i.action));
    if (!page.next_cursor) return all;
    cursor = page.next_cursor;
  }
};

describe("requesting a reviewed export (EG-11)", () => {
  it("only an accepted or revised, fresh assessment can be exported; the decision version is pinned", async () => {
    const w = await world();
    const proposed = await assessText(w, "Reports for PU-001 to PU-028 state opening at 08:30.");
    expect((await request(w, "rev", { assessmentId: proposed.id, format: "markdown", expectedVersion: 1 })).status).toBe(409); // never decided
    await review(w, "rev", proposed.id, { action: "reject", reason: "Not needed", expectedVersion: 1 });
    expect((await request(w, "rev", { assessmentId: proposed.id, format: "markdown", expectedVersion: 2 })).status).toBe(409); // rejected
    const a = await acceptedAssessment(w, "Reports for PU-001 to PU-027 state opening at 08:30.");
    expect((await request(w, "rev", { assessmentId: a.id, format: "markdown", expectedVersion: 1 })).status).toBe(409); // wrong decision version
    expect((await request(w, "rev", { assessmentId: a.id, format: "markdown", expectedVersion: 2 })).status).toBe(202);
  });

  it("is reviewer+ only, needs Idempotency-Key and expectedVersion, and strangers or other projects get 404", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const b = { assessmentId: a.id, format: "markdown", expectedVersion: a.reviewVersion };
    for (const who of ["obs1", "analyst"]) expect((await request(w, who, b)).status).toBe(403);
    expect((await request(w, "stranger", b)).status).toBe(404);
    expect((await request(w, "rev2", b)).status).toBe(404);
    expect((await request(w, "rev", b, null)).status).toBe(400);
    expect((await request(w, "rev", { assessmentId: a.id, format: "markdown" })).status).toBe(428);
    expect((await request(w, "rev", { ...b, format: "pdf" })).status).toBe(400);
    expect((await request(w, "rev", { ...b, assessmentId: "nope" })).status).toBe(404);
  });

  it("replays one Idempotency-Key as one export and one job; a different body under the same key is 409", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const k = key("exp");
    const b = { assessmentId: a.id, format: "markdown", expectedVersion: a.reviewVersion };
    const one = await request(w, "rev", b, k), two = await request(w, "rev", b, k);
    expect(two.body).toEqual(one.body);
    expect([...w.store.docs.keys()].filter((x) => x.includes("/exports/"))).toHaveLength(1);
    expect((await request(w, "rev", { ...b, format: "json" }, k)).status).toBe(409);
  });

  it("an accepted assessment that has since gone stale cannot be exported", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    await submit(w, "obs1", "At fictional polling unit PU-031, voting opened at 08:30 WAT on 1 December 2026.");
    await drain(w); await confirmAll(w);
    expect((await getA(w, a.id)).freshness).toBe("stale");
    const r = await request(w, "rev", { assessmentId: a.id, format: "markdown", expectedVersion: a.reviewVersion });
    expect(r.status).toBe(409);
    expect((r.body as { error: { message: string } }).error.message).toMatch(/stale/);
  });
});

describe("building and downloading (EG-11)", () => {
  it("builds a Markdown export with snapshot ID, validation status, denominator, citations and limitations; download is audited", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    expect((await getX(w, id)).status).toBe("queued");
    await drain(w);
    const x = await getX(w, id);
    expect(x).toMatchObject({ status: "ready", downloadable: true });
    expect(x.note).toMatch(/cannot be recalled/);
    const r = await download(w, id);
    expect(r.status).toBe(200);
    expect(r.file).toMatchObject({ contentType: "text/markdown; charset=utf-8" });
    expect(r.file!.filename).toMatch(/^evidencegap-[0-9a-f]{8}\.md$/);
    const md = text(r);
    for (const must of [`Snapshot ID: \`${a.snapshotId}\``, `Snapshot SHA-256: \`${a.snapshotSha256}\``, "Validation status: **validated**", "**28 of 40**", "SYNTHETIC DATA", "MOCK MODE", "Accepted", "cannot be recalled", "Cited excerpts", "not independently verified"]) expect(md).toContain(must);
    expect(x.sha256).toHaveLength(64);
    expect(x.sizeBytes).toBe(r.file!.bytes.length);
    expect(await auditActions(w)).toEqual(expect.arrayContaining(["export.requested", "export.built", "export.downloaded"]));
  });

  it("builds a JSON export that parses and matches the assessment, with the reviewer's final labels", async () => {
    const w = await world();
    const a = await assessText(w, "PU-001 opened at 08:30. The election was fair.");
    await review(w, "rev", a.id, { action: "revise", reason: "Only one observer", finalLabels: [{ claimIndex: 0, label: "insufficient" }], expectedVersion: 1 });
    const { id } = await exportOf(w, a, "json", 2);
    await drain(w);
    const r = await download(w, id);
    expect(r.file).toMatchObject({ contentType: "application/json; charset=utf-8" });
    const doc = JSON.parse(text(r)) as { kind: string; snapshot: { id: string }; validation: { status: string }; decision: { action: string; reason: string }; claims: Array<{ label: string; finalLabel: string; revisedByReviewer: boolean }>; coverage: { received: number; applicable: number; percent: number }; limitations: string[]; dataMode: string; generation: { providerMode: string } };
    expect(doc).toMatchObject({ kind: "evidencegap.reviewed-assessment", snapshot: { id: a.snapshotId }, validation: { status: "validated" }, decision: { action: "revise", reason: "Only one observer" }, dataMode: "synthetic", generation: { providerMode: "mock" } });
    expect(doc.claims.map((c) => [c.label, c.finalLabel, c.revisedByReviewer])).toEqual([["supported", "insufficient", true], ["out_of_scope", "out_of_scope", false]]);
    expect(doc.coverage).toMatchObject({ received: 28, applicable: 40, percent: 70 });
    expect(doc.limitations.join(" ")).toMatch(/cannot be recalled/);
  });

  it("hostile draft wording is inert in the exported Markdown", async () => {
    const w = await world();
    const a = await acceptedAssessment(w, "PU-001 opened at 08:30. <script>alert(1)</script> [x](http://evil.example) # Not a heading");
    const { id } = await exportOf(w, a);
    await drain(w);
    const md = text(await download(w, id));
    expect(md).not.toMatch(/(^|[^\\])</m);
    expect(md).not.toMatch(/(^|[^\\])\]\(/m);
    expect(md).not.toMatch(/^> # /m);
  });

  it("only reviewers can read or download exports; contributors and strangers cannot", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    await drain(w);
    for (const who of ["obs1", "analyst"]) {
      expect((await getExportHandler(w.deps, bearer(who), "o1", "p1", id)).status).toBe(403);
      expect((await download(w, id, who)).status).toBe(403);
      expect((await getExports(w.deps, bearer(who), "o1", "p1", {})).status).toBe(403);
    }
    expect((await download(w, id, "stranger")).status).toBe(404);
    expect((await getExportDownload(w.deps, bearer("rev2"), "o1", "p2", id)).status).toBe(404);
    expect((await download(w, "../x")).status).toBe(404);
    expect(body<{ items: X[] }>(await getExports(w.deps, bearer("rev"), "o1", "p1", { assessmentId: a.id })).items).toHaveLength(1);
  });

  it("a tampered stored export fails its integrity check and is not served", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    await drain(w);
    const key0 = [...w.blobs.objects.keys()].find((k) => k.startsWith("exports/"))!;
    w.blobs.objects.set(key0, new TextEncoder().encode("tampered"));
    const r = await download(w, id);
    expect(r.status).toBe(409);
    expect((r.body as { error: { message: string } }).error.message).toMatch(/integrity/);
  });
});

describe("revoked sources invalidate exports (AT-13, EG-11)", () => {
  it("withdrawing a cited source after the export was built makes it non-downloadable immediately", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    await drain(w);
    expect((await download(w, id)).status).toBe(200);
    await withdrawCited(w, a);
    const x = await getX(w, id);
    expect(x).toMatchObject({ status: "invalidated", downloadable: false });
    expect(x.invalidationReason).toMatch(/invalidated|cited source revision/);
    const r = await download(w, id);
    expect(r.status).toBe(409);
    expect((r.body as { error: { message: string } }).error.message).toMatch(/invalidated/);
    expect(r.file).toBeUndefined();
    const actions = await auditActions(w);
    expect(actions.filter((a2) => a2 === "export.invalidated")).toHaveLength(1);
    // a new export of the same assessment is refused until it is reassessed and re-reviewed
    expect((await request(w, "rev", { assessmentId: a.id, format: "markdown", expectedVersion: a.reviewVersion })).status).toBe(409);
  });

  it("the check happens at every download, not only when the status changes (no background job needed)", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    await drain(w);
    await withdrawCited(w, a);
    // The stored export doc still says "ready"; download must still refuse.
    const stored = w.store.docs.get(`orgs/o1/projects/p1/exports/${id}`)!;
    expect(stored["status"]).toBe("ready");
    expect((await download(w, id)).status).toBe(409);
    expect(w.store.docs.get(`orgs/o1/projects/p1/exports/${id}`)!["status"]).toBe("invalidated");
  });

  it("a source withdrawn between request and build invalidates the export; nothing becomes downloadable", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    await withdrawCited(w, a); // before the build job runs
    await drain(w);
    expect(await getX(w, id)).toMatchObject({ status: "invalidated", downloadable: false });
    expect((await download(w, id)).status).toBe(409);
    expect([...w.blobs.objects.keys()].filter((k) => k.startsWith("exports/"))).toHaveLength(0);
  });

  it("a source withdrawn DURING the build (after the content is written) still ends invalidated", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const original = w.deps.evidence.blobs;
    let triggered = false;
    w.deps.evidence.blobs = {
      get: (k) => original.get(k),
      delete: (k) => original.delete(k),
      put: async (k, bytes, ct) => {
        await original.put(k, bytes, ct);
        if (k.startsWith("exports/") && !triggered) { triggered = true; await withdrawCited(w, a); }
      },
    };
    const { id } = await exportOf(w, a);
    await drain(w);
    expect(triggered).toBe(true);
    // Inspect the STORED record before any read can repair it: the build itself must have refused to publish.
    expect(w.store.docs.get(`orgs/o1/projects/p1/exports/${id}`)).toMatchObject({ status: "invalidated" });
    expect(w.store.docs.get(`orgs/o1/projects/p1/outbox_jobs/export-${id}`)).toMatchObject({ status: "cancelled", errorCode: "invalidated" });
    expect(await getX(w, id)).toMatchObject({ status: "invalidated", downloadable: false });
    expect((await download(w, id)).status).toBe(409);
  });

  it("a newer human decision invalidates an export made for the earlier one", async () => {
    const w = await world();
    const a = await assessText(w, "PU-001 opened at 08:30. PU-002 opened at 08:30.");
    await review(w, "rev", a.id, { action: "accept", expectedVersion: 1 });
    const { id } = await exportOf(w, a, "markdown", 2);
    await drain(w);
    expect((await download(w, id)).status).toBe(200);
    await review(w, "rev", a.id, { action: "revise", reason: "Second thoughts", finalLabels: [{ claimIndex: 0, label: "insufficient" }], expectedVersion: 2 });
    expect(await getX(w, id)).toMatchObject({ status: "invalidated", downloadable: false });
    expect(body<X>(await getExportHandler(w.deps, bearer("rev"), "o1", "p1", id)).invalidationReason).toMatch(/newer human decision/);
    // exporting the new decision works
    const next = await exportOf(w, a, "markdown", 3);
    await drain(w);
    expect(next.r.status).toBe(202);
    expect((await download(w, next.id)).status).toBe(200);
  });

  it("excluding (not withdrawing) a cited source, or revising its text, also invalidates", async () => {
    const w = await world();
    const a = await acceptedAssessment(w);
    const { id } = await exportOf(w, a);
    await drain(w);
    const evidenceId = a.claims[0]!.citations[0]!.revisionId.replace(/_r\d+$/, "");
    const ev = w.store.docs.get(evidencePath(SCOPE, evidenceId))!;
    await postEligibility(w.deps, bearer("rev"), "o1", "p1", evidenceId, json({ eligibility: "excluded", reason: "Looks fabricated", expectedVersion: ev["version"] }));
    expect(await getX(w, id)).toMatchObject({ status: "invalidated", downloadable: false });
  });

  it("audit records the export lifecycle without exported content", async () => {
    const w = await world();
    const a = await acceptedAssessment(w, "PU-001 opened at 08:30. Secret wording abc123.");
    const { id } = await exportOf(w, a);
    await drain(w);
    await download(w, id);
    let all = "";
    for (let cursor: string | undefined; ;) {
      const page = body<{ items: unknown[]; next_cursor: string | null }>(await listAudit(w.deps, bearer("rev"), "o1", "p1", { limit: "100", cursor }));
      all += JSON.stringify(page.items);
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
    expect(all).toContain("export.downloaded");
    expect(all).not.toContain("Secret wording");
  });
});
