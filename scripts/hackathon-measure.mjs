// Reads the LOCAL emulator directly and reports what the extractor produced for the organiser-data incident reports.
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error("Refusing to run: emulator only."); process.exit(1); }
initializeApp({ projectId: "demo-evidencegap" });
const db = getFirestore(), base = "orgs/demo-org/projects/demo-project";
const [claims, revs, evid] = await Promise.all(["claims", "evidence_revisions", "evidence"].map((c) => db.collection(`${base}/${c}`).get()));
const text = new Map(revs.docs.map((d) => [d.data().evidenceId, d.data().text]));
const live = [...text.entries()].filter(([, t]) => /SIM-\d{5}/.test(t));
const status = {}; for (const e of evid.docs) status[e.data().status] = (status[e.data().status] ?? 0) + 1;
console.log("evidence", evid.size, JSON.stringify(status), "| incident reports with text:", live.length, "| claims:", claims.size);
let locOk = 0, locNull = 0, locWrong = 0, timeSet = 0; const ev = {}, per = {};
for (const d of claims.docs) {
  const c = d.data(), t = text.get(c.evidenceId) ?? "", pu = /SIM-\d{5}/.exec(t)?.[0];
  if (c.state === "superseded") continue;
  per[c.evidenceId] = (per[c.evidenceId] ?? 0) + 1;
  const s = c.structured; if (s.locationCode === null) locNull++; else if (s.locationCode === pu) locOk++; else locWrong++;
  if (s.eventTime !== null) timeSet++; ev[s.eventType] = (ev[s.eventType] ?? 0) + 1;
}
console.log("locationCode correct", locOk, "| null", locNull, "| wrong", locWrong);
console.log("eventType", JSON.stringify(ev), "| eventTime set (must be 0, no zone in the data):", timeSet);
console.log("reports with no claim:", live.filter(([id]) => !per[id]).length, "| max claims in one report:", Math.max(0, ...Object.values(per)));
console.log("sample:", JSON.stringify(claims.docs.slice(0, 3).map((d) => ({ q: d.data().quote.slice(0, 80), s: d.data().structured }))));
