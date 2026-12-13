import { readFileSync } from "node:fs";
import { postEvidence } from "../../apps/functions/src/http/evidenceHandlers";
import { getClaims, postClaimReview, postPlan } from "../../apps/functions/src/http/m2Handlers";
import { getAssessmentHandler, postAssess, postAssessmentReview, postConclusion } from "../../apps/functions/src/http/m4Handlers";
import { postEligibility } from "../../apps/functions/src/http/m3Handlers";
import { processJob } from "../../apps/functions/src/services/jobs";
import { evidencePath } from "../../apps/functions/src/services/evidence";
import { SCOPE, makeWorld } from "./memory";

export type World = ReturnType<typeof makeWorld>;
export const enc = (s: string) => new TextEncoder().encode(s);
export const json = (o: unknown) => enc(JSON.stringify(o));
export const bearer = (u: string) => `Bearer ${u}`;
export const body = <T>(r: { body: unknown }) => r.body as T;
let n = 0;
export const key = (p: string) => `${p}-${String(++n).padStart(6, "0")}`;

const scenario = JSON.parse(readFileSync("fixtures/scenario.json", "utf8")) as {
  expected_slots: Array<{ location_id: string; event_type: string; starts_at: string; ends_at: string; applicable: boolean }>;
  evidence: Array<{ text: string }>;
};
export const planRows = scenario.expected_slots.map((s) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable }));
export const SCOPE_DEFAULTS = { referenceDate: "2026-12-01", utcOffset: "+01:00" };

export async function drain(w: World) {
  for (let i = 0; i < 300; i++) {
    const queued = [...w.store.docs.entries()].filter(([k, v]) => k.includes("/outbox_jobs/") && v["status"] === "queued");
    if (queued.length === 0) return;
    for (const [k] of queued) await processJob(w.deps.evidence, SCOPE, k.split("/").pop()!);
  }
  throw new Error("jobs did not settle");
}

export const submit = async (w: World, who: string, text: string) =>
  body<{ evidenceId: string }>(await postEvidence(w.deps, bearer(who), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text, pseudonym: "obs", originKind: "observer_report" }), headers: {} })).evidenceId;

type ClaimRow = { id: string; version: number; state: string; structured: Record<string, string | null> };
export const confirmAll = async (w: World) => {
  const items = body<{ items: ClaimRow[] }>(await getClaims(w.deps, bearer("analyst"), "o1", "p1", {})).items;
  for (const c of items) if (c.state === "proposed" && c.structured["locationCode"]) await postClaimReview(w.deps, bearer("rev"), "o1", "p1", c.id, json({ decision: "confirmed", expectedVersion: c.version }));
};

/** 40-slot plan plus `upTo` confirmed reports (fixture wording), all at 08:30 unless `otherTimes` says otherwise. */
export async function world(otherTimes: Record<number, string> = {}, upTo = 28) {
  const w = makeWorld();
  await postPlan(w.deps, bearer("admin"), "o1", "p1", json({ slots: planRows, reason: "demo" }), key("plan"));
  const actors = ["obs1", "obs2", "obs3", "obs4"];
  for (let i = 0; i < upTo; i++) {
    const num = i + 1;
    const template = scenario.evidence[i % scenario.evidence.length]!.text.replace(/PU-\d{3}/, `PU-${String(num).padStart(3, "0")}`);
    await submit(w, actors[i % 4]!, otherTimes[num] ? template.replace("08:30", otherTimes[num]) : template);
  }
  await drain(w);
  await confirmAll(w);
  return w;
}

export type A = {
  id: string; runStatus: string; freshness: string; reviewState: string; reviewVersion: number; snapshotId: string; snapshotSha256: string;
  claims: Array<{ label: string; citations: Array<{ revisionId: string; quote: string }> }>;
};
export const getA = async (w: World, id: string) => body<A>(await getAssessmentHandler(w.deps, bearer("analyst"), "o1", "p1", id));

/** Create a conclusion, assess it, drain the jobs and return the assessment. */
export async function assessText(w: World, text: string, scopeExtra: object = {}): Promise<A> {
  const c = body<{ id: string; version: number }>(await postConclusion(w.deps, bearer("analyst"), "o1", "p1", json({ title: "Check", draftText: text, scope: { ...SCOPE_DEFAULTS, ...scopeExtra } }), key("con")));
  const r = await postAssess(w.deps, bearer("analyst"), "o1", "p1", c.id, json({ expectedVersion: c.version }), key("as"));
  await drain(w);
  return getA(w, body<{ assessmentId: string }>(r).assessmentId);
}

export const review = (w: World, who: string, id: string, b: object) => postAssessmentReview(w.deps, bearer(who), "o1", "p1", id, json(b));

/** An assessment that a reviewer has accepted (decision version 2). */
export async function acceptedAssessment(w: World, text = "Reports for PU-001 to PU-028 state opening at 08:30."): Promise<A> {
  const a = await assessText(w, text);
  await review(w, "rev", a.id, { action: "accept", expectedVersion: 1 });
  return getA(w, a.id);
}

/** Withdraw the evidence behind the first citation of the first claim; returns its evidence ID. */
export async function withdrawCited(w: World, a: A, who = "rev"): Promise<string> {
  const revisionId = a.claims[0]!.citations[0]!.revisionId;
  const evidenceId = revisionId.replace(/_r\d+$/, "");
  const ev = w.store.docs.get(evidencePath(SCOPE, evidenceId))!;
  const r = await postEligibility(w.deps, bearer(who), "o1", "p1", evidenceId, json({ eligibility: "withdrawn", reason: "Observer withdrew the report", expectedVersion: ev["version"] }));
  if (r.status !== 200) throw new Error("withdraw failed " + r.status);
  return evidenceId;
}
