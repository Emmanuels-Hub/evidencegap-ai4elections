// Seeds SYNTHETIC demo users and memberships.
//   Default: local emulators only (refuses otherwise).
//   Hosted demo (explicit, guarded): node scripts/seed-demo.mjs --hosted --project <real-project-id>
//     requires CONFIRM_SYNTHETIC_DEMO=yes and DEMO_PASSWORD (12+ characters, chosen by you, NEVER the emulator password),
//     uses your Google application-default credentials, and refuses demo-* projects and any emulator setting.
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const refuse = (msg) => { console.error("Refusing to seed: " + msg); process.exit(1); };
const hosted = process.argv.includes("--hosted");
const argAfter = (flag) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : undefined; };
let PASSWORD = "demo-password-123"; // emulator only
if (hosted) {
  const project = argAfter("--project");
  if (!project || /^demo-/.test(project)) refuse("--hosted needs --project <a real project id>, not a demo-* emulator project.");
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) refuse("emulator settings are present; unset them so nothing is half local and half hosted.");
  if (process.env.CONFIRM_SYNTHETIC_DEMO !== "yes") refuse("set CONFIRM_SYNTHETIC_DEMO=yes to confirm this project holds synthetic demo data only.");
  const pw = process.env.DEMO_PASSWORD ?? "";
  if (pw.length < 12 || pw === "demo-password-123") refuse("set DEMO_PASSWORD to a password of at least 12 characters that you choose (not the emulator password).");
  PASSWORD = pw;
  initializeApp({ projectId: project });
  console.log("Seeding HOSTED project " + project + " with synthetic demo accounts.");
} else {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    refuse("emulator env vars not set. Set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 and FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 while the emulators run (or use --hosted, see the top of this file).");
  }
  initializeApp({ projectId: "demo-evidencegap" });
}
const ORG = "demo-org";
const PROJECT = "demo-project";
const users = [
  ["reviewer", "reviewer"],
  ["contributor", "contributor"],
  ["admin", "admin"],
];
const db = getFirestore();
for (const [name, role] of users) {
  const email = name + "@demo.test";
  let uid;
  try {
    uid = (await getAuth().getUserByEmail(email)).uid;
  } catch {
    uid = (await getAuth().createUser({ email, password: PASSWORD, displayName: "Demo " + name })).uid;
  }
  await db.doc("orgs/" + ORG + "/projects/" + PROJECT + "/members/" + uid).set({
    schemaVersion: 1, orgId: ORG, projectId: PROJECT, uid, email, role, active: true, version: 1, createdAt: new Date().toISOString(),
  });
  console.log("seeded " + email + " as " + role);
}

// An account that is not a member of any project: the admin can add it from the Members screen (and revoke it again).
try { await getAuth().getUserByEmail("newcomer@demo.test"); } catch {
  await getAuth().createUser({ email: "newcomer@demo.test", password: PASSWORD, displayName: "Demo newcomer" });
  console.log("created newcomer@demo.test (not a member)");
}
