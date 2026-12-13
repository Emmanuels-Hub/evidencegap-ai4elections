// Loads a sample of the ORGANISERS' synthetic starter data (fixtures/hackathon/, CC BY 4.0, fictional) through the real API of the
// LOCAL emulators: a coverage plan from polling units and N incident reports as evidence. Run `npm run seed-demo` first.
// Usage: node scripts/load-hackathon.mjs [incidentCount=40] [unitCount=900]
// The filed category and severity are NOT put into the text (they are the gold labels). Incident timestamps in the data carry no time zone, so none is added: the report text states the time "(no time zone stated)".
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error("Refusing to run: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST while the emulators run.");
  process.exit(1);
}
const API = process.env.API_BASE ?? "http://127.0.0.1:5001/demo-evidencegap/us-central1/api/api/v1/organisations/demo-org/projects/demo-project";
const PASSWORD = "demo-password-123";
const incidentCount = Number(process.argv[2] ?? 40), unitCount = Math.min(Number(process.argv[3] ?? 900), 2000);
initializeApp({ projectId: "demo-evidencegap" });

const rows = (name) => {
  const [head, ...lines] = readFileSync(new URL(`../fixtures/hackathon/${name}`, import.meta.url), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], v])));
};
const units = rows("polling_units_synthetic.csv").slice(0, unitCount);
const incidents = rows("incident_reports_synthetic.csv").slice(0, incidentCount);

async function token(name) {
  const r = await fetch("http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: name + "@demo.test", password: PASSWORD, returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function api(tok, path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: "Bearer " + tok, ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 429) { await new Promise((res) => setTimeout(res, 7000)); return api(tok, path, init); } // per-user submission rate limit: wait and retry (idempotency keys make retries safe)
  if (!r.ok) throw new Error(`${init.method ?? "GET"} ${path} -> ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}
void getAuth;
const admin = await token("admin"), contributor = await token("contributor");

// Plan: one "opening" slot per unit on the data's fictional election day, window 06:00-12:00 at UTC+1 (an assumption of ours, stated in the plan reason).
const slots = units.map((u) => ({ locationCode: u.pu_id, label: u.pu_id, state: u.state, eventType: "opening", startsAt: "2030-01-15T06:00:00+01:00", endsAt: "2030-01-15T12:00:00+01:00", applicable: true }));
const plan = await api(admin, "/plans", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "hackathon-plan-v1" }, body: JSON.stringify({ slots, reason: `Organiser starter data: first ${units.length} polling units (zone assumed UTC+1)` }) });
console.log(`plan version ${plan.version}: ${plan.counts.applicable} slots`);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
let ok = 0;
for (const inc of incidents) {
  const [d, t] = inc.timestamp.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const text = `At fictional polling unit ${inc.pu_id}: ${inc.description} Reported at ${t.slice(0, 5)} on ${day} ${MONTHS[m - 1]} ${y} (no time zone stated).`;
  await api(contributor, "/evidence", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "hackathon-" + inc.incident_id }, body: JSON.stringify({ text, pseudonym: `${inc.reporter_type}-${inc.incident_id}`, originKind: "observer_report" }) });
  ok++;
}
console.log(`submitted ${ok} incident reports from the organiser data (synthetic). Extraction runs in the background.`);
