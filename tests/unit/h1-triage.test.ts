import { describe, expect, it } from "vitest";
import { detectPersonalData, hasPersonalData, suppressSmallCounts } from "@evidencegap/domain";
import { postEvidence } from "../../apps/functions/src/http/evidenceHandlers";
import { getClaims, getCoverageHandler, postClaimReview, postPlan } from "../../apps/functions/src/http/m2Handlers";
import { postAssess, postAssessmentReview, postConclusion } from "../../apps/functions/src/http/m4Handlers";
import { postExport } from "../../apps/functions/src/http/m5Handlers";
import { getTriage, postTriageReview } from "../../apps/functions/src/http/m9Handlers";
import { deleteEvidence } from "../../apps/functions/src/http/m7Handlers";
import { confirmationPhrase } from "../../apps/functions/src/services/deletion";
import { evidencePath } from "../../apps/functions/src/services/evidence";
import { SCOPE, makeWorld, providerWith } from "../helpers/memory";
import { bearer, body, drain, json, key, planRows, SCOPE_DEFAULTS, type World } from "../helpers/flow";
import { MockProvider } from "../../apps/functions/src/providers/mock";

type TriageItem = { evidenceId: string; version: number; state: string; suggestion: { category: string; severity: number }; final: { category: string; severity: number } | null; personalData: { names: boolean; phones: boolean; emails: boolean }; excerpt: string };
type TriageList = { items: TriageItem[]; summary: { rows: Array<{ category: string; total: number | null; bySeverity: Array<number | null> }> } };
const REPORT = (n: number, extra = "") => `At fictional polling unit PU-${String(n).padStart(3, "0")}, voting opened at 08:30 WAT on 1 December 2026${extra}.`;
async function submit(w: World, who: string, text: string) {
  return body<{ evidenceId: string }>(await postEvidence(w.deps, bearer(who), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text, pseudonym: "obs", originKind: "observer_report" }), headers: {} })).evidenceId;
}
const list = async (w: World, who = "analyst") => body<TriageList>(await getTriage(w.deps, bearer(who), "o1", "p1"));
const review = (w: World, who: string, id: string, b: object) => postTriageReview(w.deps, bearer(who), "o1", "p1", id, json(b));

describe("personal-data heuristics and small-number suppression", () => {
  it("flags titled names, introduced names, Nigerian phone numbers and emails, but not ordinary reports", () => {
    expect(detectPersonalData("Mr Okoro told voters to leave").names).toBe(true);
    expect(detectPersonalData("Chief Adebayo was seen at the unit").names).toBe(true);
    expect(detectPersonalData("a man named Musa shouted").names).toBe(true);
    expect(detectPersonalData("call 08031234567 for details").phones).toBe(true);
    expect(detectPersonalData("call +234 803 123 4567").phones).toBe(true);
    expect(detectPersonalData("write to someone@example.org").emails).toBe(true);
    expect(hasPersonalData(detectPersonalData("Very long queue and no shade at Plateau L3-W2."))).toBe(false);
    expect(hasPersonalData(detectPersonalData("At fictional polling unit PU-001, voting opened at 08:30 WAT on 1 December 2026."))).toBe(false);
  });
  it("hides counts under k, keeps zeros, and hides a second cell so a lone hidden cell cannot be recovered from the total", () => {
    expect(suppressSmallCounts([{ total: 7, a: 7, b: 0 }], 5)).toEqual([{ total: 7, a: 7, b: 0 }]);
    expect(suppressSmallCounts([{ total: 3, a: 3, b: 0 }], 5)).toEqual([{ total: null, a: null, b: 0 }]);
    // total 12 = 9 + 3: hiding only the 3 would reveal it as 12 - 9, so the smallest visible cell goes too
    const r = suppressSmallCounts([{ total: 12, a: 9, b: 3 }], 5)[0]!;
    expect(r).toEqual({ total: 12, a: null, b: null }); // 12 is known, but not how it splits between the two hidden cells
    // zero cells never count as protection
    expect(suppressSmallCounts([{ total: 12, a: 9, b: 3, c: 0 }], 5)[0]).toEqual({ total: 12, a: null, b: null, c: 0 });
  });
});

describe("incident triage: the AI suggests, a person decides (H1)", () => {
  it("creates one proposed suggestion per report and hides it from contributors and strangers", async () => {
    const w = makeWorld();
    const id = await submit(w, "obs1", "Materials arrived late at Imo L1-W2. Voters were waiting.");
    await drain(w);
    const t = await list(w);
    expect(t.items).toHaveLength(1);
    expect(t.items[0]).toMatchObject({ evidenceId: id, state: "proposed", final: null, suggestion: { category: "logistics_delay" } });
    expect((await getTriage(w.deps, bearer("obs1"), "o1", "p1")).status).toBe(403);
    expect((await getTriage(w.deps, bearer("stranger"), "o1", "p1")).status).toBe(404);
    // the summary counts people's decisions only: nothing is confirmed yet
    expect(t.summary.rows.every((r) => r.total === 0)).toBe(true);
  });
  it("only reviewers decide; confirm, change (reason required), reject, and stale versions conflict", async () => {
    const w = makeWorld();
    const a = await submit(w, "obs1", "Voters report being intimidated near Cross L1-W1.");
    const b = await submit(w, "obs2", "Card reader not working at Cross L2-W1.");
    const c = await submit(w, "obs3", "Very long queue and no shade at Cross L3-W1.");
    await drain(w);
    const v = async (id: string) => (await list(w)).items.find((x) => x.evidenceId === id)!.version;
    expect((await review(w, "analyst", a, { decision: "confirmed", expectedVersion: 1 })).status).toBe(403);
    expect((await review(w, "rev", a, { decision: "confirmed" })).status).toBe(428);
    expect((await review(w, "rev", a, { decision: "confirmed", expectedVersion: 9 })).status).toBe(409);
    expect((await review(w, "rev", a, { decision: "confirmed", expectedVersion: await v(a) })).status).toBe(200);
    expect((await review(w, "rev", a, { decision: "confirmed", expectedVersion: 1 })).status).toBe(409); // already decided: the version moved on
    expect((await review(w, "rev", b, { decision: "changed", severity: 1, expectedVersion: await v(b) })).status).toBe(422); // reason needed
    expect((await review(w, "rev", b, { decision: "changed", expectedVersion: await v(b), reason: "x" })).status).toBe(422); // nothing to change
    expect((await review(w, "rev", b, { decision: "changed", severity: 1, reason: "Only one reader failed", expectedVersion: await v(b) })).status).toBe(200);
    expect((await review(w, "rev", c, { decision: "rejected", expectedVersion: await v(c) })).status).toBe(422);
    expect((await review(w, "rev", c, { decision: "rejected", reason: "Not an incident", expectedVersion: await v(c) })).status).toBe(200);
    const items = (await list(w)).items;
    expect(items.find((x) => x.evidenceId === a)).toMatchObject({ state: "confirmed", final: { category: "intimidation", severity: 4 } });
    expect(items.find((x) => x.evidenceId === b)).toMatchObject({ state: "changed", final: { category: "equipment_failure", severity: 1 } });
    expect(items.find((x) => x.evidenceId === c)).toMatchObject({ state: "rejected", final: null });
  });
  it("the summary hides groups smaller than five and shows them once there are five confirmed", async () => {
    const w = makeWorld();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await submit(w, `obs${(i % 4) + 1}`, `Very long queue and no shade at Cross L${i}-W1.`));
    await drain(w);
    for (const id of ids.slice(0, 4)) await review(w, "rev", id, { decision: "confirmed", expectedVersion: 1 });
    const row = (t: TriageList) => t.summary.rows.find((r) => r.category === "queue_management")!;
    expect(row(await list(w)).total).toBeNull(); // 4 < 5
    for (const id of ids.slice(4)) await review(w, "rev", id, { decision: "confirmed", expectedVersion: 1 });
    expect(row(await list(w)).total).toBe(6);
  });
  it("bad model output is rejected and stores no suggestion (fail closed)", async () => {
    const w = makeWorld();
    w.deps.evidence.provider = providerWith({ triageIncident: async () => ({ ...((await new MockProvider().triageIncident({ text: "x" })) as object), category: "totally_made_up" }) });
    await submit(w, "obs1", "Voters report being intimidated near Cross L1-W1.");
    await drain(w);
    expect((await list(w)).items).toHaveLength(0);
  });
  it("a report that appears to name a person is flagged, and permanent deletion removes the suggestion with its excerpt", async () => {
    const w = makeWorld();
    const id = await submit(w, "obs1", "Chief Adebayo ZEBRA9912 stopped voters at the gate.");
    await drain(w);
    const t = (await list(w)).items[0]!;
    expect(t.personalData.names).toBe(true);
    expect(t.excerpt).toContain("ZEBRA9912");
    const ver = w.store.docs.get(evidencePath(SCOPE, id))!["version"] as number;
    const r = await deleteEvidence(w.deps, bearer("admin"), "o1", "p1", id, json({ reason: "withdrawn by the observer", expectedVersion: ver, confirmation: confirmationPhrase(id) }));
    expect(r.status).toBeLessThan(300);
    await drain(w);
    expect(JSON.stringify([...w.store.docs.entries()])).not.toContain("ZEBRA9912");
    expect((await list(w)).items).toHaveLength(0);
  });
});

describe("export gate for personal data", () => {
  it("refuses an export whose cited excerpt appears to name a person until a reviewer acknowledges it", async () => {
    const w = makeWorld();
    await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots: planRows, reason: "demo" }), key("plan"));
    const actors = ["obs1", "obs2", "obs3", "obs4"];
    for (let i = 1; i <= 28; i++) await submit(w, actors[(i - 1) % 4]!, i === 1 ? REPORT(1, " as reported by Mr Okoro") : REPORT(i));
    await drain(w);
    for (const c of body<{ items: Array<{ id: string; version: number; state: string; structured: Record<string, string | null> }> }>(await getClaims(w.deps, bearer("analyst"), "o1", "p1", {})).items) {
      if (c.state === "proposed" && c.structured["locationCode"]) await postClaimReview(w.deps, bearer("rev"), "o1", "p1", c.id, json({ decision: "confirmed", expectedVersion: c.version }));
    }
    const con = body<{ id: string; version: number }>(await postConclusion(w.deps, bearer("analyst"), "o1", "p1", json({ title: "T", draftText: "Reports for PU-001 to PU-028 state opening at 08:30.", scope: SCOPE_DEFAULTS }), key("con")));
    const ar = body<{ assessmentId: string }>(await postAssess(w.deps, bearer("analyst"), "o1", "p1", con.id, json({ expectedVersion: con.version }), key("as")));
    await drain(w);
    await postAssessmentReview(w.deps, bearer("rev"), "o1", "p1", ar.assessmentId, json({ action: "accept", expectedVersion: 1 }));
    const ask = (extra: object) => postExport(w.deps, bearer("rev"), "o1", "p1", json({ assessmentId: ar.assessmentId, format: "markdown", expectedVersion: 2, ...extra }), key("exp"));
    const blocked = await ask({});
    expect(blocked.status).toBe(409);
    expect(JSON.stringify(blocked.body)).toContain("PERSONAL_DATA");
    expect((await ask({ acknowledgePersonalData: true })).status).toBe(202);
  });
});

describe("large plans (the organiser starter data has 900 polling units)", () => {
  it("commits 900 slots in chunks and coverage counts all of them as the denominator", async () => {
    const w = makeWorld();
    const slots = Array.from({ length: 900 }, (_, i) => ({ ...planRows[0]!, locationCode: `SIM-${String(i + 1).padStart(5, "0")}`, label: `SIM-${String(i + 1).padStart(5, "0")}` }));
    const r = await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots, reason: "organiser starter data" }), key("plan"));
    expect(r.status).toBe(201);
    const cov = body<{ applicable: number; received: number; missing: unknown[] }>(await getCoverageHandler(w.deps, bearer("analyst"), "o1", "p1", {}));
    expect(cov.applicable).toBe(900);
    expect(cov.received).toBe(0);
    expect(cov.missing).toHaveLength(900);
  });
});
