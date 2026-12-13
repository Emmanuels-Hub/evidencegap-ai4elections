import { useCallback, useEffect, useRef, useState } from "react";
import { Scale } from "lucide-react";
import { InfoTip } from "./components";
import type { Assessment, Conclusion, LabelValue, Role } from "@evidencegap/contracts";
import { ApiError, assessConclusion, createConclusion, getAssessment, listConclusions, retryJob, reviewAssessment } from "./api";
import { atLeast } from "./panels";
import { poll } from "./poll";
import { ExportControls } from "./panels5";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");

/** Labels are shown as words plus a symbol, never colour alone. */
const LABEL: Record<LabelValue, { text: string; mark: string; help: string }> = {
  supported: { text: "Supported", mark: "✔", help: "Supported by the submitted evidence, not independently verified." },
  contradicted: { text: "Contradicted", mark: "✖", help: "Submitted evidence points to an incompatible proposition; this does not prove it false." },
  mixed: { text: "Mixed", mark: "±", help: "Supporting and opposing evidence both exist." },
  insufficient: { text: "Insufficient evidence", mark: "?", help: "The submitted evidence does not cover the claim's scope." },
  out_of_scope: { text: "Out of scope", mark: "–", help: "This project does not evaluate this kind of claim." },
};
const CHIP: Record<string, string> = { supported: "support", contradicted: "conflict", mixed: "warn", insufficient: "warn", out_of_scope: "" };
const FRESH_TEXT = { fresh: "Fresh", stale: "STALE: evidence changed since this assessment", invalidated: "INVALIDATED: a cited source is no longer eligible" } as const;
const REVIEW_TEXT = { proposed: "Proposed (no human decision yet)", accepted: "Accepted by a reviewer", revised: "Revised by a reviewer", rejected: "Rejected by a reviewer" } as const;

function AssessmentView({ id, role, onChanged }: { id: string; role: Role; onChanged: () => void }) {
  const [a, setA] = useState<Assessment | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [revised, setRevised] = useState<Record<number, LabelValue>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => { getAssessment(id).then((r) => { setA(r); setErr(null); }).catch((e) => setErr(errText(e))); }, [id]);
  useEffect(() => { setA(null); load(); }, [load]);
  useEffect(() => {
    // Poll quickly while the run is in progress. Afterwards keep refreshing: freshness can change at any time
    // (a source is withdrawn, new evidence is confirmed) and a reviewer must never act on an out-of-date "Fresh".
    const running = !a || a.runStatus === "queued" || a.runStatus === "running";
    return poll(load, running ? 2000 : 8000);
  }, [a?.runStatus, load]);
  if (err) return <p role="alert">{err}</p>;
  if (!a) return <p>Loading assessment…</p>;

  const decide = (action: "accept" | "revise" | "reject") => {
    setMsg(null);
    const finalLabels = Object.entries(revised).map(([i, label]) => ({ claimIndex: Number(i), label }));
    reviewAssessment(a.id, { action, expectedVersion: a.reviewVersion, ...(reason.trim() ? { reason: reason.trim() } : {}), ...(action === "revise" ? { finalLabels } : {}) })
      .then(() => { setReason(""); setRevised({}); load(); onChanged(); }).catch((e) => setMsg(errText(e)));
  };

  return (
    <section aria-label="Assessment">
      <p className="notice">
        {a.provider ? <>Produced by the <strong>{a.provider.mode === "mock" ? "MOCK provider (deterministic rules, not a real model)" : "live provider"}</strong> · model {a.provider.model} · prompt {a.provider.promptVersion}. </> : null}
        {a.notice}
      </p>
      {a.runStatus === "queued" || a.runStatus === "running" ? <p role="status">Assessment {a.runStatus}…</p> : null}
      {a.runStatus === "failed" && (
        <div role="alert">
          The assessment run failed ({a.errorCode ?? "error"}). No labels were produced; this is not a finding about the evidence.{" "}
          {atLeast(role, "analyst") && <button onClick={() => retryJob(a.jobId).then(() => { setA(null); load(); }).catch((e) => setMsg(errText(e)))}>Retry</button>}
        </div>
      )}
      {a.runStatus === "succeeded" && (
        <>
          <p>
            Frozen snapshot: {a.snapshot.observationCount} confirmed observation(s), plan version {a.snapshot.planVersion ?? "none"}{a.snapshot.cutoff ? `, cutoff ${new Date(a.snapshot.cutoff).toLocaleString()}` : ""}.{" "}
            <strong>{FRESH_TEXT[a.freshness]}</strong>{a.freshnessReasons.length > 0 && <> ({a.freshnessReasons.join(" ")})</>}
          </p>
          <p>Review state: <strong>{REVIEW_TEXT[a.reviewState]}</strong></p>
          <ol className="cards">
            {a.claims.map((c, i) => {
              const L = LABEL[c.label];
              return (
                <li key={i} className="atom">
                  <div>“{c.text}”</div>
                  <div className="verdict"><span className={`chip ${CHIP[c.label]}`}>{L.mark} {L.text}</span> <span className="small muted">{L.help}</span></div>
                  {c.overridden && c.aiLabel && <div className="small muted">The model proposed “{LABEL[c.aiLabel].text}”; the evidence rules gave “{L.text}”, which is used.</div>}
                  <div>{c.rationale}</div>
                  {c.facts && <div className="small muted">Expected slots in scope: {c.facts.universe}. Supporting: {c.facts.supported}. Contrary: {c.facts.opposed}. Conflicting: {c.facts.conflicted}. No confirmed observation: {c.facts.missing}.</div>}
                  {c.limitations.length > 0 && <ul className="small muted">{c.limitations.map((l, j) => <li key={j}>{l}</li>)}</ul>}
                  {c.notes.length > 0 && <ul className="small muted">{c.notes.map((l, j) => <li key={j}>{l}</li>)}</ul>}
                  {c.citations.length > 0 && (
                    <details><summary>{c.citations.length} cited excerpt(s)</summary>
                      <ul>{c.citations.map((q, j) => <li key={j}><blockquote>{q.quote}</blockquote><span className="small muted">revision {q.revisionId.slice(0, 8)}, characters {q.start}–{q.end}</span></li>)}</ul>
                    </details>
                  )}
                  {atLeast(role, "reviewer") && a.freshness === "fresh" && (
                    <label>Revise to{" "}
                      <select value={revised[i] ?? ""} onChange={(e) => setRevised((r) => { const n = { ...r }; if (e.target.value) n[i] = e.target.value as LabelValue; else delete n[i]; return n; })}>
                        <option value="">(keep)</option>
                        {(Object.keys(LABEL) as LabelValue[]).filter((l) => l !== c.label && (l !== "supported" || c.label === "supported")).map((l) => <option key={l} value={l}>{LABEL[l].text}</option>)}
                      </select>
                    </label>
                  )}
                </li>
              );
            })}
          </ol>
          {a.limitations.length > 0 && <details><summary>Limitations ({a.limitations.length})</summary><ul>{a.limitations.map((l, j) => <li key={j}>{l}</li>)}</ul></details>}
          {a.decisions.length > 0 && (
            <>
              <h4>Decisions (append-only)</h4>
              <ul>{a.decisions.map((d) => <li key={d.version}>v{d.version}: {d.action} by {d.actorId.slice(0, 8)}{d.reason ? ` — ${d.reason}` : ""}</li>)}</ul>
            </>
          )}
          {atLeast(role, "reviewer") && <ExportControls a={a} />}
          {atLeast(role, "reviewer") ? (
            <div>
              <label>Reason (needed to reject or revise) <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} style={{ width: 300 }} /></label>{" "}
              {a.freshness === "fresh" && <><button onClick={() => decide("accept")}>Accept</button>{" "}<button onClick={() => decide("revise")} disabled={Object.keys(revised).length === 0}>Save revision</button>{" "}</>}
              <button onClick={() => decide("reject")}>Reject</button>
              {a.freshness !== "fresh" && <p className="small muted">This assessment is {a.freshness}. Run a new assessment before accepting or revising; you can still reject it.</p>}
            </div>
          ) : <p className="small muted">Only reviewers can accept, revise or reject.</p>}
        </>
      )}
      {msg && <p role="alert">{msg}</p>}
    </section>
  );
}

/** Conclusion checker (analyst+). Labels are suggestions about the submitted evidence; humans decide. */
export function ConclusionsPanel({ role }: { role: Role }) {
  const [items, setItems] = useState<Conclusion[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("Opening times");
  const [text, setText] = useState("");
  const [referenceDate, setReferenceDate] = useState("2026-12-01");
  const [utcOffset, setUtcOffset] = useState("+01:00");
  const [onTimeBy, setOnTimeBy] = useState("");
  const [open, setOpen] = useState<{ conclusionId: string; assessmentId: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const createKey = useRef(crypto.randomUUID());
  const load = useCallback(() => { listConclusions().then((r) => { setItems(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); }, [load]);

  const create = () => {
    setMsg(null);
    createConclusion({ title, draftText: text, scope: { referenceDate, utcOffset, ...(onTimeBy ? { onTimeBy } : {}) } }, createKey.current)
      .then(() => { createKey.current = crypto.randomUUID(); setText(""); load(); }).catch((e) => setMsg(errText(e)));
  };
  const check = (c: Conclusion) => {
    setMsg(null);
    assessConclusion(c.id, c.version, crypto.randomUUID()).then((assessmentId) => { setOpen({ conclusionId: c.id, assessmentId }); load(); }).catch((e) => setMsg(errText(e)));
  };

  return (
    <section aria-label="Conclusion checker" className="workbench">
      <h2><Scale size={22} aria-hidden="true" className="text-brand" />Check a draft conclusion <InfoTip term="assessment" /></h2>
      <p className="small muted">
        The draft is split into atomic claims and each is checked against a frozen snapshot of reviewer-confirmed evidence. Results are suggestions; “supported”
        means supported by the submitted evidence only. Try: “All 40 polling units opened at 08:30.” or “Reports for PU-001 to PU-028 state opening at 08:30.”
      </p>
      {err && <p role="alert">{err}</p>}
      <form onSubmit={(e) => { e.preventDefault(); create(); }} className="fields">
        <label>Title <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></label>
        <label className="wide">Draft conclusion <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} required maxLength={2000} style={{ width: "100%" }} /></label>
        <div className="row">
          <label>Reference date <input value={referenceDate} onChange={(e) => setReferenceDate(e.target.value)} pattern="\d{4}-\d{2}-\d{2}" required /></label>{" "}
          <label>UTC offset <input value={utcOffset} onChange={(e) => setUtcOffset(e.target.value)} pattern="[+-]\d{2}:\d{2}" required size={7} /></label>{" "}
          <label>“On time” means by <input value={onTimeBy} onChange={(e) => setOnTimeBy(e.target.value)} placeholder="08:45" pattern="([01]\d|2[0-3]):[0-5]\d" size={6} /></label>
        </div>
        <div><button type="submit">Save draft</button> {msg && <span role="alert">{msg}</span>}</div>
      </form>
      {items && items.length === 0 && <p className="empty">No drafts yet. Write a conclusion above to check it against the evidence.</p>}
      <ul className="cards">
        {(items ?? []).map((c) => (
          <li key={c.id + c.version}>
            <strong>{c.title}</strong> (v{c.version}): {c.draftText}{" "}
            <button onClick={() => check(c)}>Check against evidence</button>{" "}
            {c.latestAssessmentId && <button onClick={() => setOpen({ conclusionId: c.id, assessmentId: c.latestAssessmentId! })}>Show latest result</button>}
            {open?.conclusionId === c.id && <AssessmentView id={open.assessmentId} role={role} onChanged={load} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
