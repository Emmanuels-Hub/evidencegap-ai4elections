import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onRequest } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { assertSafeRuntime } from "./security/auth.js";
import { getProjectSummary, listAudit, healthLive, readProviderMode, type Deps } from "./http/handlers.js";
import { getEvidence, getEvidenceList, getJob, postEvidence, postJobRetry } from "./http/evidenceHandlers.js";
import { getClaims, getCoverageHandler, postClaimReview, postEvidenceRevision, postPlan, postPlanExclusions, postPlanPreview } from "./http/m2Handlers.js";
import { getRelationships, getTaskHandler, getTasks, patchTask, postAnalyse, postEligibility, postRelationshipReview, postTask } from "./http/m3Handlers.js";
import { getAssessmentHandler, getConclusionAssessments, getConclusionHandler, getConclusions, patchConclusionHandler, postAssess, postAssessmentReview, postConclusion } from "./http/m4Handlers.js";
import { getExportDownload, getExportHandler, getExports, postExport } from "./http/m5Handlers.js";
import { deleteEvidence, getDeletions } from "./http/m7Handlers.js";
import { getTriage, postTriageReview } from "./http/m9Handlers.js";
import { getComplaints, patchComplaint, postComplaint } from "./http/m10Handlers.js";
import { deleteMember, getAssignable, getMembers, patchMember, postMember } from "./http/m8Handlers.js";
import { FirestoreStore } from "./services/firestoreTx.js";
import { processJob } from "./services/jobs.js";
import { selectProvider } from "./providers/extract.js";
import type { BlobStore } from "./services/store.js";
import { MAX_UPLOAD_BYTES } from "@evidencegap/domain";

assertSafeRuntime(process.env);
const projectId = process.env["GCLOUD_PROJECT"] ?? "demo-evidencegap";
// The default bucket comes from FIREBASE_CONFIG (set by Cloud Functions and the emulator). Projects created since late
// 2024 use `<id>.firebasestorage.app`, not `<id>.appspot.com`, so the old name is only a last resort.
function defaultBucket(): string {
  try {
    const cfg = JSON.parse(process.env["FIREBASE_CONFIG"] ?? "{}") as { storageBucket?: string };
    if (cfg.storageBucket) return cfg.storageBucket;
  } catch { /* fall through */ }
  return `${projectId}.appspot.com`;
}
initializeApp({ storageBucket: process.env["STORAGE_BUCKET"] ?? defaultBucket() });
const db = getFirestore();

const blobs: BlobStore = {
  async put(key, bytes, contentType) {
    await getStorage().bucket().file(key).save(Buffer.from(bytes), { contentType, resumable: false });
  },
  async get(key) {
    const f = getStorage().bucket().file(key);
    const [exists] = await f.exists();
    if (!exists) return null;
    const [buf] = await f.download();
    return new Uint8Array(buf);
  },
  async delete(key) {
    await getStorage().bucket().file(key).delete({ ignoreNotFound: true });
  },
};
const providerMode = readProviderMode(process.env["PROVIDER_MODE"]);
// Live mode reads the OpenAI key from Secret Manager (set with `firebase functions:secrets:set OPENAI_API_KEY`); it is never in a file.
const liveSecrets = providerMode === "live" ? ["OPENAI_API_KEY"] : [];
const evidence = { store: new FirestoreStore(db), blobs, now: () => new Date(), provider: selectProvider(providerMode), synthetic: process.env["SYNTHETIC_MODE"] !== "false" };

const deps: Deps = {
  verifyToken: async (token) => { const d = await getAuth().verifyIdToken(token, true); return { uid: d.uid }; },
  repo: {
    async getProjectMembership({ orgId, projectId }, uid) {
      const snap = await db.doc(`orgs/${orgId}/projects/${projectId}/members/${uid}`).get();
      return snap.exists ? snap.data() : null;
    },
    async listAuditEvents({ orgId, projectId }, afterSequence, limit) {
      const snap = await db.collection(`orgs/${orgId}/projects/${projectId}/audit_events`)
        .where("sequence", ">", afterSequence).orderBy("sequence").limit(limit).get();
      return snap.docs.map((d) => d.data());
    },
  },
  identity: {
    async findUidByEmail(email) {
      try { return (await getAuth().getUserByEmail(email)).uid; } catch { return null; }
    },
  },
  providerMode,
  synthetic: process.env["SYNTHETIC_MODE"] !== "false",
  evidence,
};

const ID = "([^/]+)";
const P = `^/organisations/${ID}/projects/${ID}`;

export const api = onRequest({ maxInstances: 10, cors: false, memory: "512MiB", secrets: liveSecrets, invoker: "public" /* reachable via Hosting; every route still checks the sign-in token, role and scope */ }, async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Content-Type-Options", "nosniff");
  const path = req.path.replace(/^\/api(\/v1)?/, "");
  const auth = req.header("authorization");
  const q = (k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string) : undefined);
  const send = (r: { status: number; body: object; file?: { bytes: Uint8Array; contentType: string; filename: string } }) => {
    if (r.file) {
      // Authorised private download: never cached, never sniffed, always an attachment.
      res.status(r.status).set({ "Content-Type": r.file.contentType, "Content-Disposition": `attachment; filename="${r.file.filename}"`, "Cache-Control": "private, no-store" }).send(Buffer.from(r.file.bytes));
      return;
    }
    res.status(r.status).json(r.body);
  };
  let m: RegExpExecArray | null;

  if (req.method === "GET" && path === "/health/live") return send(healthLive(deps));
  if (req.method === "GET" && (m = new RegExp(P + "$").exec(path))) return send(await getProjectSummary(deps, auth, m[1]!, m[2]!));
  if (req.method === "GET" && (m = new RegExp(P + "/audit$").exec(path))) return send(await listAudit(deps, auth, m[1]!, m[2]!, { limit: q("limit"), cursor: q("cursor") }));
  if (req.method === "GET" && (m = new RegExp(P + "/evidence$").exec(path))) return send(await getEvidenceList(deps, auth, m[1]!, m[2]!, { limit: q("limit"), cursor: q("cursor") }));
  if (req.method === "GET" && (m = new RegExp(P + "/evidence/" + ID + "$").exec(path))) return send(await getEvidence(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "GET" && (m = new RegExp(P + "/jobs/" + ID + "$").exec(path))) return send(await getJob(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "POST" && (m = new RegExp(P + "/jobs/" + ID + "/retry$").exec(path))) return send(await postJobRetry(deps, auth, m[1]!, m[2]!, m[3]!));
  const rawBody = req.rawBody ?? Buffer.alloc(0);
  const idem = req.header("idempotency-key");
  if (req.method === "GET" && (m = new RegExp(P + "/coverage$").exec(path))) return send(await getCoverageHandler(deps, auth, m[1]!, m[2]!, { eventType: q("eventType") }));
  if (req.method === "GET" && (m = new RegExp(P + "/claims$").exec(path))) return send(await getClaims(deps, auth, m[1]!, m[2]!, { evidenceId: q("evidenceId") }));
  if (req.method === "GET" && (m = new RegExp(P + "/complaints$").exec(path))) return send(await getComplaints(deps, auth, m[1]!, m[2]!));
  if (req.method === "POST" && (m = new RegExp(P + "/complaints$").exec(path))) return send(await postComplaint(deps, auth, m[1]!, m[2]!, rawBody, idem));
  if (req.method === "PATCH" && (m = new RegExp(P + "/complaints/" + ID + "$").exec(path))) return send(await patchComplaint(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "GET" && (m = new RegExp(P + "/triage$").exec(path))) return send(await getTriage(deps, auth, m[1]!, m[2]!));
  if (req.method === "POST" && (m = new RegExp(P + "/triage/" + ID + "/review$").exec(path))) return send(await postTriageReview(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "GET" && (m = new RegExp(P + "/members$").exec(path))) return send(await getMembers(deps, auth, m[1]!, m[2]!));
  if (req.method === "GET" && (m = new RegExp(P + "/assignable$").exec(path))) return send(await getAssignable(deps, auth, m[1]!, m[2]!));
  if (req.method === "POST" && (m = new RegExp(P + "/members$").exec(path))) return send(await postMember(deps, auth, m[1]!, m[2]!, rawBody));
  if (req.method === "PATCH" && (m = new RegExp(P + "/members/" + ID + "$").exec(path))) return send(await patchMember(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "DELETE" && (m = new RegExp(P + "/members/" + ID + "$").exec(path))) return send(await deleteMember(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "GET" && (m = new RegExp(P + "/deletions$").exec(path))) return send(await getDeletions(deps, auth, m[1]!, m[2]!));
  if (req.method === "DELETE" && (m = new RegExp(P + "/evidence/" + ID + "$").exec(path))) return send(await deleteEvidence(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "GET" && (m = new RegExp(P + "/exports$").exec(path))) return send(await getExports(deps, auth, m[1]!, m[2]!, { assessmentId: q("assessmentId") }));
  if (req.method === "GET" && (m = new RegExp(P + "/exports/" + ID + "$").exec(path))) return send(await getExportHandler(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "GET" && (m = new RegExp(P + "/exports/" + ID + "/download$").exec(path))) return send(await getExportDownload(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "POST" && (m = new RegExp(P + "/exports$").exec(path))) return send(await postExport(deps, auth, m[1]!, m[2]!, rawBody, idem));
  if (req.method === "GET" && (m = new RegExp(P + "/conclusions$").exec(path))) return send(await getConclusions(deps, auth, m[1]!, m[2]!));
  if (req.method === "GET" && (m = new RegExp(P + "/conclusions/" + ID + "$").exec(path))) return send(await getConclusionHandler(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "GET" && (m = new RegExp(P + "/conclusions/" + ID + "/assessments$").exec(path))) return send(await getConclusionAssessments(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "GET" && (m = new RegExp(P + "/assessments/" + ID + "$").exec(path))) return send(await getAssessmentHandler(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "PATCH" && (m = new RegExp(P + "/conclusions/" + ID + "$").exec(path))) return send(await patchConclusionHandler(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/conclusions$").exec(path))) return send(await postConclusion(deps, auth, m[1]!, m[2]!, rawBody, idem));
  if (req.method === "POST" && (m = new RegExp(P + "/conclusions/" + ID + "/assess$").exec(path))) return send(await postAssess(deps, auth, m[1]!, m[2]!, m[3]!, rawBody, idem));
  if (req.method === "POST" && (m = new RegExp(P + "/assessments/" + ID + "/review$").exec(path))) return send(await postAssessmentReview(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "GET" && (m = new RegExp(P + "/relationships$").exec(path))) return send(await getRelationships(deps, auth, m[1]!, m[2]!, { kind: q("kind"), state: q("state") }));
  if (req.method === "GET" && (m = new RegExp(P + "/tasks$").exec(path))) return send(await getTasks(deps, auth, m[1]!, m[2]!, { status: q("status"), mine: q("mine") }));
  if (req.method === "GET" && (m = new RegExp(P + "/tasks/" + ID + "$").exec(path))) return send(await getTaskHandler(deps, auth, m[1]!, m[2]!, m[3]!));
  if (req.method === "PATCH" && (m = new RegExp(P + "/tasks/" + ID + "$").exec(path))) return send(await patchTask(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/tasks$").exec(path))) return send(await postTask(deps, auth, m[1]!, m[2]!, rawBody, idem));
  if (req.method === "POST" && (m = new RegExp(P + "/relationships/analyse$").exec(path))) return send(await postAnalyse(deps, auth, m[1]!, m[2]!, idem));
  if (req.method === "POST" && (m = new RegExp(P + "/relationships/" + ID + "/review$").exec(path))) return send(await postRelationshipReview(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/evidence/" + ID + "/eligibility$").exec(path))) return send(await postEligibility(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/plans/preview$").exec(path))) return send(await postPlanPreview(deps, auth, m[1]!, m[2]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/plans/exclusions$").exec(path))) return send(await postPlanExclusions(deps, auth, m[1]!, m[2]!, rawBody, idem));
  if (req.method === "POST" && (m = new RegExp(P + "/plans$").exec(path))) return send(await postPlan(deps, auth, m[1]!, m[2]!, rawBody, idem));
  if (req.method === "POST" && (m = new RegExp(P + "/claims/" + ID + "/review$").exec(path))) return send(await postClaimReview(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/evidence/" + ID + "/revisions$").exec(path))) return send(await postEvidenceRevision(deps, auth, m[1]!, m[2]!, m[3]!, rawBody));
  if (req.method === "POST" && (m = new RegExp(P + "/evidence$").exec(path))) {
    const declared = Number(req.header("content-length") ?? "0");
    if (declared > MAX_UPLOAD_BYTES + 4096) return send({ status: 413, body: { error: { code: "payload_too_large", message: "File too large" } } });
    return send(await postEvidence(deps, auth, m[1]!, m[2]!, {
      contentType: req.header("content-type"), idempotencyKey: req.header("idempotency-key"), rawBody: req.rawBody ?? Buffer.alloc(0),
      headers: { pseudonym: req.header("x-source-pseudonym"), originKind: req.header("x-origin-kind"), eventTime: req.header("x-event-time") },
    }));
  }
  if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method)) return send({ status: 405, body: { error: { code: "invalid_request", message: "Method not allowed" } } });
  return send({ status: 404, body: { error: { code: "not_found", message: "Not found" } } });
});

/** Job dispatcher: runs a job whenever its document becomes `queued` (create, or manual/automatic retry). */
export const dispatchJob = onDocumentWritten(
  { document: "orgs/{orgId}/projects/{projectId}/outbox_jobs/{jobKey}", memory: "512MiB", timeoutSeconds: 120, maxInstances: 5, secrets: liveSecrets },
  async (event) => {
    // Safe to run on any write that leaves the job queued: claiming is an atomic queued→running transaction, so
    // duplicate or late deliveries become no-ops.
    const after = event.data?.after?.data();
    if (!after || after["status"] !== "queued") return;
    const { orgId, projectId: pid, jobKey } = event.params;
    await processJob(evidence, { orgId, projectId: pid }, jobKey);
  },
);
