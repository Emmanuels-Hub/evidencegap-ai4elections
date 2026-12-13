import { useCallback, useEffect, useRef, useState } from "react";
import type { Claim, CoverageResponse, PlanPreviewResponse, Role, StructuredClaim, EvidenceDetail } from "@evidencegap/contracts";
import { CircleDashed, LayoutDashboard, Map as MapIcon } from "lucide-react";
import { InfoTip, Term } from "./components";
import { useI18n } from "./i18n";
import { showToast } from "./toast";
import { StateMap } from "./StateMap";
import { poll } from "./poll";
import { ApiError, commitPlan, excludeSlots, getCoverage, listClaims, previewPlan, reviewClaim, reviseEvidence } from "./api";

const RANK: Record<Role, number> = { contributor: 0, analyst: 1, reviewer: 2, admin: 3 };
export const atLeast = (role: Role, min: Role) => RANK[role] >= RANK[min];
const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");
const fmt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** Coverage dashboard (analyst+). Always shows the denominator; N/A is never rendered as 0% or 100%. */
export function CoveragePanel({ role, refreshKey, onChanged }: { role: Role; refreshKey: number; onChanged: () => void }) {
  const { t } = useI18n();
  const [c, setC] = useState<CoverageResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const load = useCallback(() => { getCoverage().then((r) => { setC(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); return poll(load, 15000); }, [load, refreshKey]);
  if (err) return <p role="alert">{err}</p>;
  if (!c) return <div role="status" aria-label="Loading coverage" className="grid gap-3"><div className="skeleton h-10 w-1/3" /><div className="skeleton w-2/3" /><div className="skeleton w-1/2" /></div>;

  async function exclude() {
    setMsg(null);
    try {
      const r = await excludeSlots([...picked], reason, key.current);
      key.current = crypto.randomUUID(); setPicked(new Set()); setReason("");
      setMsg(`Created plan version ${r.version}; the earlier version is unchanged.`); load(); onChanged();
    } catch (e) { setMsg(errText(e)); }
  }

  return (
    <section aria-label="Coverage dashboard">
      <h2><LayoutDashboard size={22} aria-hidden="true" className="text-brand" /><Term term="coverage">{t("coverage.title")}</Term></h2>
      <div className="hero">
        <div>
          <p className="big-number">
            {c.percent === null ? <strong>N/A</strong> : <strong>{c.received} of {c.applicable}</strong>}
            {c.percent !== null && <span className="pct">({c.percent}%)</span>}
          </p>
          {c.percent !== null && <div className="meter" aria-hidden="true" style={{ "--w": `${c.percent}%` } as React.CSSProperties}><span /></div>}
          <p>
            {c.percent === null ? c.notAvailableReason : <>Denominator: {c.applicable} {c.denominatorLabel}. Plan version {c.planVersion}{c.planReason ? ` (${c.planReason})` : ""}.</>}
          </p>
        </div>
        {c.percent !== null && (
          <div aria-hidden="true">
            <div className="field">
              {Array.from({ length: c.received }, (_, i) => <i key={"r" + i} style={{ "--i": i } as React.CSSProperties} />)}
              {c.missing.map((m, i) => <i key={m.key} className="gap" style={{ "--i": c.received + i } as React.CSSProperties}>{m.locationCode.replace(/^[A-Za-z]+-/, "")}</i>)}
            </div>
            <div className="legend"><span><i />{t("coverage.legendDone")}</span><span><i className="gap" />{t("coverage.legendGap")}</span></div>
          </div>
        )}
      </div>
      <div className="stats">
        <p className="stat"><b>{c.locations.withObservation} of {c.locations.applicable}</b><span>{c.locations.label}</span></p>
        <p className="stat"><b>{c.confirmedObservations}</b><span>confirmed observations matched to slots</span></p>
        <p className="stat"><b>{c.unmatchedObservations}</b><span>unmatched observations</span></p>
      </div>
      <p className="small muted">{c.note}</p>
      {c.percent !== null && <StateMap rows={c.byState} minGroup={c.byStateMinGroup} unassigned={c.byStateUnassigned} />}
      {msg && <p role="status">{msg}</p>}
      {c.missing.length > 0 && (
        <>
          <h3 className="flex items-center gap-2"><CircleDashed size={18} aria-hidden="true" />{t("coverage.missingTitle", { count: c.missing.length })} <InfoTip term="unknown" /></h3>
          <p className="small muted">Unknown, not proof of misconduct.</p>
          <div className="scroll" role="region" aria-label="Missing slots table" tabIndex={0}><table>
            <thead><tr>{role === "admin" && <th scope="col">Select</th>}<th scope="col">Location</th><th scope="col">Event</th><th scope="col">Window</th></tr></thead>
            <tbody>
              {c.missing.map((m) => (
                <tr key={m.key}>
                  {role === "admin" && <td><input type="checkbox" aria-label={`Select ${m.locationCode}`} checked={picked.has(m.key)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(m.key); else n.delete(m.key); return n; })} /></td>}
                  <td>{m.label}</td><td>{m.eventType}</td><td>{fmt(m.startsAt)} to {fmt(m.endsAt)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {role === "admin" && picked.size > 0 && (
            <form onSubmit={(e) => { e.preventDefault(); void exclude(); }} style={{ marginTop: 8 }}>
              <label>Reason these {picked.size} slot(s) are not applicable <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} /></label>{" "}
              <button type="submit">Mark not applicable (new plan version)</button>
            </form>
          )}
        </>
      )}
      {c.notApplicable.length > 0 && (
        <>
          <h3>Not applicable ({c.notApplicable.length})</h3>
          <ul>{c.notApplicable.map((n) => <li key={n.key}>{n.locationCode} {n.eventType}: {n.reason}</li>)}</ul>
        </>
      )}
    </section>
  );
}

/** Plan import (admin): validate first, then commit as a new immutable version. */
export function PlanPanel({ onCommitted }: { onCommitted: () => void }) {
  const [csv, setCsv] = useState("locationCode,label,eventType,startsAt,endsAt,applicable,exclusionReason\n");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<PlanPreviewResponse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const run = async (fn: () => Promise<void>) => { setMsg(null); try { await fn(); } catch (e) { setMsg(errText(e)); } };
  return (
    <section aria-label="Coverage plan import">
      <h2><MapIcon size={22} aria-hidden="true" className="text-brand" />Coverage plan (admin)</h2>
      <p className="small muted">CSV columns: locationCode, label, eventType, startsAt, endsAt (RFC 3339 with UTC offset), applicable, exclusionReason. Each commit creates a new immutable version.</p>
      <label>Plan CSV<textarea value={csv} onChange={(e) => { setCsv(e.target.value); setPreview(null); }} rows={5} style={{ width: "100%", fontFamily: "monospace" }} /></label>
      <label>Or choose a CSV file <input type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setCsv(t); setPreview(null); }); }} /></label>
      <div><button onClick={() => run(async () => setPreview(await previewPlan({ csv })))}>Validate</button></div>
      {preview && (preview.valid
        ? <p role="status">Valid: {preview.counts.total} slots, {preview.counts.applicable} applicable, {preview.counts.notApplicable} not applicable.</p>
        : <div role="alert"><p>{preview.errors.length} problem(s):</p><ul>{preview.errors.slice(0, 20).map((er, i) => <li key={i}>Row {er.row}, {er.field}: {er.message}</li>)}</ul></div>)}
      {preview?.valid && (
        <form onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await commitPlan({ csv }, reason, key.current); key.current = crypto.randomUUID(); setMsg(`Committed plan version ${r.version}.`); setPreview(null); onCommitted(); }); }}>
          <label>Reason for this plan version <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} /></label>{" "}
          <button type="submit">Commit as new version</button>
        </form>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}

function ClaimRow({ claim, canReview, onDone }: { claim: Claim; canReview: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const [s, setS] = useState<StructuredClaim>(claim.structured);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const editable = canReview && (claim.state === "proposed" || claim.state === "accepted" || claim.state === "rejected");
  const changed = s.locationCode !== claim.structured.locationCode || s.eventType !== claim.structured.eventType || s.eventTime !== claim.structured.eventTime;
  const toNull = (v: string) => (v.trim() === "" ? null : v.trim());
  async function decide(decision: "confirmed" | "rejected") {
    setMsg(null);
    try {
      await reviewClaim(claim.id, { decision, expectedVersion: claim.version, ...(decision === "confirmed" && changed ? { corrected: s } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) });
      showToast(t("toast.saved"));
      onDone();
    } catch (e) { setMsg(errText(e)); }
  }
  const inputStyle = { width: 160 };
  return (
    <li>
      <blockquote>{claim.quote}</blockquote>
      <div>State: <strong>{claim.state}</strong> (v{claim.version}){claim.decidedBy ? `, decided by ${claim.decidedBy.slice(0, 8)}` : ""}{claim.reason ? `: ${claim.reason}` : ""}</div>
      {editable ? (
        <div>
          <label>Location <input style={inputStyle} value={s.locationCode ?? ""} onChange={(e) => setS({ ...s, locationCode: toNull(e.target.value) })} /></label>{" "}
          <label>Event <input style={inputStyle} value={s.eventType ?? ""} onChange={(e) => setS({ ...s, eventType: toNull(e.target.value) })} /></label>{" "}
          <label>Event time (with offset) <input style={{ width: 230 }} value={s.eventTime ?? ""} onChange={(e) => setS({ ...s, eventTime: toNull(e.target.value) })} placeholder="2026-12-01T08:30:00+01:00" /></label>{" "}
          <label>Reason <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>{" "}
          <button onClick={() => decide("confirmed")}>Confirm mapping</button>{" "}
          <button onClick={() => decide("rejected")}>Reject</button>
        </div>
      ) : (
        <div>Location {claim.structured.locationCode ?? "unknown"}, event {claim.structured.eventType ?? "unknown"}, time {claim.structured.eventTime ?? "unknown"}</div>
      )}
      {msg && <p role="alert">{msg}</p>}
    </li>
  );
}

/** Proposed claims for one evidence item (analyst+ see, reviewer+ decide) and text correction (analyst+). */
export function ClaimsPanel({ evidence, role, onChanged }: { evidence: EvidenceDetail; role: Role; onChanged: () => void }) {
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fixText, setFixText] = useState(evidence.currentRevision?.text ?? "");
  const [fixReason, setFixReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => { listClaims(evidence.id).then((c) => { setClaims(c); setErr(null); }).catch((e) => setErr(errText(e))); }, [evidence.id]);
  useEffect(() => { load(); }, [load, evidence.currentRevision?.id, evidence.claimsJob?.status]);
  useEffect(() => { setFixText(evidence.currentRevision?.text ?? ""); }, [evidence.currentRevision?.id, evidence.currentRevision?.text]);
  if (!atLeast(role, "analyst")) return null;
  const visible = (claims ?? []).filter((c) => c.state !== "superseded");
  const superseded = (claims ?? []).length - visible.length;
  return (
    <section aria-label="Claims">
      <h3>Proposed claims</h3>
      <p className="small muted">
        Claims are suggestions from the <strong>mock</strong> extractor. Nothing counts toward coverage until a reviewer confirms the mapping, and confirming does not verify that the report is true.
        {evidence.claimsJob && <> Claim job: {evidence.claimsJob.status}{evidence.claimsJob.errorCode ? ` (${evidence.claimsJob.errorCode})` : ""}.</>}
      </p>
      {err && <p role="alert">{err}</p>}
      {claims && visible.length === 0 && <p>No claims for the current text{superseded ? `; ${superseded} superseded earlier claim(s) are kept in history` : ""}.</p>}
      <ul className="cards">{visible.map((c) => <ClaimRow key={c.id + c.version} claim={c} canReview={atLeast(role, "reviewer")} onDone={() => { load(); onChanged(); }} />)}</ul>
      {!atLeast(role, "reviewer") && <p className="small muted">Only reviewers can confirm or reject claims.</p>}
      {evidence.currentRevision && (
        <details>
          <summary>Correct the extracted text (creates a new revision)</summary>
          <form onSubmit={(e) => { e.preventDefault(); setMsg(null); reviseEvidence(evidence.id, { correctedText: fixText, reason: fixReason, expectedVersion: evidence.version }).then(() => { setFixReason(""); setMsg("New revision saved. Earlier claims were superseded; new claims are being proposed."); onChanged(); }).catch((er) => setMsg(errText(er))); }}>
            <textarea value={fixText} onChange={(e) => setFixText(e.target.value)} rows={4} style={{ width: "100%" }} required />
            <label>Reason <input value={fixReason} onChange={(e) => setFixReason(e.target.value)} required maxLength={500} /></label>{" "}
            <button type="submit">Save revision</button>
          </form>
          {msg && <p role="status">{msg}</p>}
        </details>
      )}
    </section>
  );
}
