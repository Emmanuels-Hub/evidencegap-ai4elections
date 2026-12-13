// Loads the SYNTHETIC 40-location scenario through the real API of the LOCAL emulators:
// commits the plan, submits the 28 fictional reports, waits for the (mock) claim proposals, then confirms them as
// the demo reviewer. Refuses to run unless the emulator env vars are set. Run `npm run seed-demo` first.
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const hosted = process.argv.includes("--hosted");
// --password: sign in with the demo password (DEMO_PASSWORD, e.g. from the git-ignored .env.demo) instead of custom tokens,
// for when the signing permission (Service Account Token Creator) is not granted. Run by the owner on their own machine.
const usePassword = hosted && process.argv.includes("--password");
if (usePassword && !process.env.DEMO_PASSWORD) { console.error("Refusing: --password needs DEMO_PASSWORD (see .env.demo)."); process.exit(1); }
const argAfter = (f) => { const i = process.argv.indexOf(f); return i >= 0 ? process.argv[i + 1] : undefined; };
const HOSTED_PROJECT = argAfter("--project");
if (hosted) {
  // Hosted demo (guarded): synthetic scenario through the deployed API. Tokens come from admin-minted custom tokens, so no password is used.
  if (!HOSTED_PROJECT || /^demo-/.test(HOSTED_PROJECT)) { console.error("Refusing: --hosted needs --project <real project id>."); process.exit(1); }
  if (process.env.CONFIRM_SYNTHETIC_DEMO !== "yes") { console.error("Refusing: set CONFIRM_SYNTHETIC_DEMO=yes (synthetic demo data only)."); process.exit(1); }
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) { console.error("Refusing: emulator settings are present."); process.exit(1); }
  if (!process.env.WEB_API_KEY) { console.error("Refusing: set WEB_API_KEY (the public web API key) to exchange custom tokens."); process.exit(1); }
} else if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error("Refusing to run: set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 and FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 while the emulators run.");
  process.exit(1);
}
const API = hosted
  ? `https://${HOSTED_PROJECT}.web.app/api/v1/organisations/demo-org/projects/demo-project`
  : process.env.API_BASE ?? "http://127.0.0.1:5001/demo-evidencegap/us-central1/api/api/v1/organisations/demo-org/projects/demo-project";
const PASSWORD = "demo-password-123"; // emulator only; hosted accounts are created without a usable shared password here
initializeApp(hosted ? { projectId: HOSTED_PROJECT, ...(process.env.SIGNER_SERVICE_ACCOUNT ? { serviceAccountId: process.env.SIGNER_SERVICE_ACCOUNT } : {}) } : { projectId: "demo-evidencegap" });
const db = getFirestore();
const scenario = JSON.parse(readFileSync(new URL("../fixtures/scenario.json", import.meta.url), "utf8"));

async function ensureUser(name, role) {
  const email = name + "@demo.test";
  let uid;
  try { uid = (await getAuth().getUserByEmail(email)).uid; } catch { uid = (await getAuth().createUser(hosted ? { email } : { email, password: PASSWORD })).uid; }
  if (usePassword) await getAuth().updateUser(uid, { password: process.env.DEMO_PASSWORD });
  await db.doc(`orgs/demo-org/projects/demo-project/members/${uid}`).set({ schemaVersion: 1, orgId: "demo-org", projectId: "demo-project", uid, email, role, active: true, version: 1, createdAt: new Date().toISOString() });
}
async function token(name) {
  if (usePassword) {
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + process.env.WEB_API_KEY, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: name + "@demo.test", password: process.env.DEMO_PASSWORD, returnSecureToken: true }),
    });
    const j = await r.json();
    if (!j.idToken) throw new Error("sign-in failed for " + name + ": " + (j.error?.message ?? "unknown"));
    return j.idToken;
  }
  if (hosted) {
    const uid = (await getAuth().getUserByEmail(name + "@demo.test")).uid;
    const custom = await getAuth().createCustomToken(uid);
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=" + process.env.WEB_API_KEY, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
    });
    const j = await r.json();
    if (!j.idToken) throw new Error("custom-token sign-in failed for " + name + ": " + JSON.stringify(j.error ?? j));
    return j.idToken;
  }
  const r = await fetch("http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: name + "@demo.test", password: PASSWORD, returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function api(tok, path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: "Bearer " + tok, ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${init.method ?? "GET"} ${path} -> ${r.status} ${JSON.stringify(j)}`);
  return j;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const n of ["obs1", "obs2", "obs3", "obs4"]) await ensureUser(n, "contributor");
const admin = await token("admin"), reviewer = await token("reviewer");
const obs = await Promise.all(["obs1", "obs2", "obs3", "obs4"].map(token));

// The scenario has no geography, so for the demo map the 40 fictional units are spread over eight states, five each (an assignment made here, not data).
const DEMO_STATES = ["Kano", "Lagos", "Rivers", "Enugu", "Kaduna", "Oyo", "Borno", "Anambra"];
const slots = scenario.expected_slots.map((s, i) => ({ locationCode: s.location_id, eventType: s.event_type, startsAt: s.starts_at, endsAt: s.ends_at, applicable: s.applicable, state: DEMO_STATES[Math.floor(i / 5) % DEMO_STATES.length] }));
const plan = await api(admin, "/plans", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "scenario-plan-v1" }, body: JSON.stringify({ slots, reason: "Synthetic 40-location opening plan" }) });
console.log(`plan version ${plan.version}: ${plan.counts.applicable} applicable slots`);

for (const [i, e] of scenario.evidence.entries()) {
  await api(obs[i % 4], "/evidence", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "scenario-" + e.id }, body: JSON.stringify({ text: e.text, pseudonym: e.source_id, originKind: "observer_report", eventTime: e.event_time }) });
}
console.log(`submitted ${scenario.evidence.length} reports; waiting for extraction and claim proposals…`);

let claims = [];
for (let i = 0; i < (hosted ? 180 : 90); i++) {
  claims = (await api(reviewer, "/claims")).items;
  if (claims.length >= scenario.evidence.length) break;
  await sleep(2000);
}
if (claims.length < scenario.evidence.length) {
  if (!hosted) { console.error(`only ${claims.length} claims after waiting; check the emulator logs`); process.exit(1); }
  console.log(`only ${claims.length} claims proposed after waiting (live AI may skip some); confirming those.`);
}
for (const c of claims.filter((x) => x.state === "proposed")) {
  await api(reviewer, `/claims/${c.id}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "confirmed", expectedVersion: c.version }) });
}
const cov = await api(reviewer, "/coverage");
console.log(`coverage: ${cov.received} of ${cov.applicable} (${cov.percent}%), ${cov.missing.length} missing. ${cov.denominatorLabel}`);
