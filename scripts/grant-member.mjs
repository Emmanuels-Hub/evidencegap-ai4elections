// Adds an EXISTING sign-in account to the synthetic demo project with a role. Hosted only; uses application-default credentials.
// Usage: CONFIRM_SYNTHETIC_DEMO=yes node scripts/grant-member.mjs --project <id> --email <email> --role reviewer|admin|analyst|contributor
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const arg = (f) => { const i = process.argv.indexOf(f); return i >= 0 ? process.argv[i + 1] : undefined; };
const project = arg("--project"), email = arg("--email"), role = arg("--role");
const refuse = (m) => { console.error("Refusing: " + m); process.exit(1); };
if (!project || /^demo-/.test(project)) refuse("--project must be a real project id");
if (process.env.CONFIRM_SYNTHETIC_DEMO !== "yes") refuse("set CONFIRM_SYNTHETIC_DEMO=yes (synthetic demo project only)");
if (!email || !["contributor", "analyst", "reviewer", "admin"].includes(role ?? "")) refuse("--email and a valid --role are required");
initializeApp({ projectId: project });
let user;
try { user = await getAuth().getUserByEmail(email); } catch { refuse(email + " has no sign-in account; create it in Firebase Authentication first"); }
const ORG = "demo-org", PROJECT = "demo-project";
await getFirestore().doc(`orgs/${ORG}/projects/${PROJECT}/members/${user.uid}`).set({
  schemaVersion: 1, orgId: ORG, projectId: PROJECT, uid: user.uid, email, role, active: true, version: 1, createdAt: new Date().toISOString(),
});
console.log(`${email} is now ${role} in ${PROJECT}`);
