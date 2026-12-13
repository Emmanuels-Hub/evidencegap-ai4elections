import { afterAll, beforeAll, describe, it } from "vitest";
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { doc, getDoc, setDoc } from "firebase/firestore";

let env: RulesTestEnvironment;
const P = "orgs/o1/projects/p1";

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-evidencegap",
    // Host/port come from FIRESTORE_EMULATOR_HOST, which `firebase emulators:exec` sets.
    firestore: { rules: readFileSync("infra/firestore.rules", "utf8") },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const mk = (uid: string, role: string, active = true) =>
      setDoc(doc(db, `${P}/members/${uid}`), { schemaVersion: 1, orgId: "o1", projectId: "p1", uid, role, active });
    await mk("reviewer1", "reviewer");
    await mk("contrib1", "contributor");
    await mk("gone1", "reviewer", false);
    await mk("analyst1", "analyst");
    await setDoc(doc(db, `${P}/audit_events/000000000001`), { sequence: 1 });
    await setDoc(doc(db, `${P}/outbox_jobs/j1`), { status: "pending" });
    await setDoc(doc(db, `${P}/meta/audit`), { sequence: 1 });
    await setDoc(doc(db, `${P}/deletions/d1`), { evidenceId: "e1" });
    await setDoc(doc(db, `${P}/deletion_ledger/d1`), { evidenceId: "e1" });
    await setDoc(doc(db, `${P}/evidence/e1`), { orgId: "o1", projectId: "p1" });
    await setDoc(doc(db, "orgs/o2/projects/p2/evidence/e2"), { orgId: "o2", projectId: "p2" });
  });
});
afterAll(async () => { await env.cleanup(); });

describe("firestore rules", () => {
  it("denies unauthenticated reads", async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), `${P}/evidence/e1`)));
  });
  it("allows reviewer read of project evidence", async () => {
    await assertSucceeds(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/evidence/e1`)));
  });
  it("denies contributor direct read of project data", async () => {
    await assertFails(getDoc(doc(env.authenticatedContext("contrib1").firestore(), `${P}/evidence/e1`)));
  });
  it("denies revoked member", async () => {
    await assertFails(getDoc(doc(env.authenticatedContext("gone1").firestore(), `${P}/evidence/e1`)));
  });
  it("denies cross-project read", async () => {
    await assertFails(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), "orgs/o2/projects/p2/evidence/e2")));
  });
  it("audit events are readable by reviewers but not analysts, contributors or outsiders", async () => {
    const path = `${P}/audit_events/000000000001`;
    await assertSucceeds(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), path)));
    await assertFails(getDoc(doc(env.authenticatedContext("analyst1").firestore(), path)));
    await assertFails(getDoc(doc(env.authenticatedContext("contrib1").firestore(), path)));
    await assertFails(getDoc(doc(env.authenticatedContext("stranger").firestore(), path)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), path)));
  });
  it("outbox and audit counter are never client-readable, even by reviewers", async () => {
    await assertFails(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/outbox_jobs/j1`)));
    await assertFails(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/meta/audit`)));
  });
  it("the deletion record and the deletion ledger are never client-readable, even by reviewers", async () => {
    await assertFails(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/deletions/d1`)));
    await assertFails(getDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/deletion_ledger/d1`)));
    await assertFails(getDoc(doc(env.authenticatedContext("analyst1").firestore(), `${P}/deletion_ledger/d1`)));
  });
  it("analysts can read ordinary project data", async () => {
    await assertSucceeds(getDoc(doc(env.authenticatedContext("analyst1").firestore(), `${P}/evidence/e1`)));
  });
  it("denies all client writes, even by reviewers", async () => {
    await assertFails(setDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/audit_events/000000000002`), { sequence: 2 }));
    await assertFails(setDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/evidence/e9`), { x: 1 }));
    await assertFails(setDoc(doc(env.authenticatedContext("reviewer1").firestore(), `${P}/members/reviewer1`), { role: "admin" }));
  });
});
