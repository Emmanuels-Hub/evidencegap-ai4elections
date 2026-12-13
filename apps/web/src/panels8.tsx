import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, EyeOff, ListChecks, Sparkles, UserRoundCheck } from "lucide-react";
import { TRIAGE_CATEGORIES, type Triage, type TriageCategory, type TriageListResponse } from "@evidencegap/contracts";
import { ApiError, getTriage, reviewTriage } from "./api";
import { poll } from "./poll";
import { useI18n } from "./i18n";
import { showToast } from "./toast";
import { atLeast } from "./panels";
import { InfoTip, Term } from "./components";
import type { Role } from "@evidencegap/contracts";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");

export const CATEGORY_LABEL_EN: Record<TriageCategory, string> = {
  logistics_delay: "Materials arrived late", positive_practice: "Good practice seen", intimidation: "Intimidation or threats",
  information_gap: "Voters lacked information", accessibility_barrier: "Hard to access for some voters", equipment_failure: "Equipment not working",
  queue_management: "Queue problems", other: "Something else",
};
export const CATEGORY_LABEL = CATEGORY_LABEL_EN;
const SEVERITY_LABEL = ["0: no concern", "1: minor", "2: moderate", "3: serious", "4: urgent"];
const STATE_LABEL: Record<Triage["state"], string> = { proposed: "Waiting for a person", confirmed: "Confirmed by a person", changed: "Changed by a person", rejected: "Rejected by a person" };

function Item({ t, canDecide, onDone }: { t: Triage; canDecide: boolean; onDone: () => void }) {
  const { t: tr } = useI18n();
  const CATEGORY_LABEL: Record<TriageCategory, string> = Object.fromEntries(TRIAGE_CATEGORIES.map((c) => [c, tr(`triage.cat.${c}`)])) as Record<TriageCategory, string>;
  const [category, setCategory] = useState<TriageCategory>(t.suggestion.category);
  const [severity, setSeverity] = useState(t.suggestion.severity);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const decide = (decision: "confirmed" | "changed" | "rejected") => {
    setBusy(true); setMsg(null);
    reviewTriage(t.evidenceId, { decision, ...(decision === "changed" ? { category, severity } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}), expectedVersion: t.version })
      .then(() => { setReason(""); showToast(tr("toast.saved")); onDone(); }).catch((e) => setMsg(errText(e))).finally(() => setBusy(false));
  };
  const pd = t.personalData, flagged = pd.names || pd.phones || pd.emails;
  const shown = t.final ?? t.suggestion;
  return (
    <li>
      <blockquote>{t.excerpt}{t.excerpt.length >= 280 ? "…" : ""}</blockquote>
      {flagged && (
        <p className="notice" role="note"><CircleAlert size={16} aria-hidden="true" className="inline mr-1" />
          This report may {[pd.names && "name a person", pd.phones && "contain a phone number", pd.emails && "contain an email address"].filter(Boolean).join(", ")}. Do not share or export it until you have checked that nothing in it is an unverified accusation.</p>
      )}
      <div className="verdict">
        <span className="chip"><Sparkles size={14} aria-hidden="true" />{t.state === "proposed" ? "AI suggests" : "AI suggested"}: {CATEGORY_LABEL[t.suggestion.category]}, severity {SEVERITY_LABEL[t.suggestion.severity]}</span>
        <span className={`chip ${t.state === "proposed" ? "warn" : t.state === "rejected" ? "conflict" : "support"}`}>
          {t.state === "proposed" ? <CircleAlert size={14} aria-hidden="true" /> : <UserRoundCheck size={14} aria-hidden="true" />}{STATE_LABEL[t.state]}
        </span>
        {t.final && <span className="chip support"><CircleCheck size={14} aria-hidden="true" />Final: {CATEGORY_LABEL[shown.category]}, severity {SEVERITY_LABEL[shown.severity]}</span>}
      </div>
      <p className="small muted">Why: {t.suggestion.rationale} ({t.suggestion.providerMode === "mock" ? "mock provider, not a real model" : `model ${t.suggestion.model}`})</p>
      {t.reason && <p className="small">Your note: {t.reason}</p>}
      {canDecide && t.state === "proposed" && (
        <div className="fields">
          <label>{tr("triage.category")}
            <select value={category} onChange={(e) => setCategory(e.target.value as TriageCategory)}>{TRIAGE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select>
          </label>
          <label><span>{tr("triage.severity")} <InfoTip term="severity" /></span>
            <select value={severity} onChange={(e) => setSeverity(Number(e.target.value))}>{SEVERITY_LABEL.map((l, i) => <option key={i} value={i}>{l}</option>)}</select>
          </label>
          <label>Reason (needed to change or reject)<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>
          <div>
            <button className="primary" disabled={busy} onClick={() => decide("confirmed")}><CircleCheck size={16} aria-hidden="true" />{tr("triage.confirm")}</button>
            <button disabled={busy || !reason.trim() || (category === t.suggestion.category && severity === t.suggestion.severity)} onClick={() => decide("changed")}>Save my change</button>
            <button disabled={busy || !reason.trim()} onClick={() => decide("rejected")}>Reject</button>
            {!reason.trim() && <span className="small muted"> Write a reason to enable Save my change and Reject.</span>}
          </div>
        </div>
      )}
      {msg && <p role="alert">{msg}</p>}
    </li>
  );
}

/** Incident triage: the AI suggests, a person decides. Summary shows only person-confirmed items and hides small counts. */
export function TriagePanel({ role }: { role: Role }) {
  const { t: tr } = useI18n();
  const [data, setData] = useState<TriageListResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => { getTriage().then((r) => { setData(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); return poll(load, 8000); }, [load]);
  const waiting = data?.items.filter((t) => t.state === "proposed") ?? [];
  const decided = data?.items.filter((t) => t.state !== "proposed") ?? [];
  return (
    <section aria-label="Incident triage">
      <h2><ListChecks size={22} aria-hidden="true" className="text-brand" /><Term term="triage">{tr("triage.title")}</Term></h2>
      <p className="small muted">{tr("triage.intro")}</p>
      {err && <div role="alert">{err} <button onClick={load}>Retry</button></div>}
      {!data && !err && <div role="status" aria-label="Loading triage" className="grid gap-3"><div className="skeleton w-2/3" /><div className="skeleton w-1/2" /></div>}
      {data && (
        <>
          <h3>Confirmed by a person</h3>
          <div className="scroll" role="region" aria-label="Triage summary table" tabIndex={0}>
            <table>
              <caption className="sr-only">Number of confirmed reports by category and severity</caption>
              <thead><tr><th scope="col">Category</th><th scope="col">All</th>{SEVERITY_LABEL.map((l, i) => <th key={i} scope="col">Severity {i}</th>)}</tr></thead>
              <tbody>
                {data.summary.rows.map((r) => (
                  <tr key={r.category}>
                    <th scope="row">{tr(`triage.cat.${r.category}`)}</th>
                    {[r.total, ...r.bySeverity].map((n, i) => <td key={i}>{n === null ? <span className="muted" title={`Hidden: fewer than ${data.summary.minGroupSize}`}><EyeOff size={14} aria-hidden="true" className="inline" /> hidden</span> : n}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">{data.summary.note}</p>

          <h3>{tr("triage.waiting", { count: waiting.length })}</h3>
          {waiting.length === 0 && <p className="empty">Nothing is waiting. New reports appear here once the AI has read them.</p>}
          {!atLeast(role, "reviewer") && waiting.length > 0 && <p className="small muted">Only reviewers can confirm, change or reject a suggestion.</p>}
          <ul className="cards">{waiting.map((t) => <Item key={t.evidenceId + t.version} t={t} canDecide={atLeast(role, "reviewer")} onDone={load} />)}</ul>

          {decided.length > 0 && <><h3>Decided ({decided.length})</h3><ul className="cards">{decided.map((t) => <Item key={t.evidenceId + t.version} t={t} canDecide={false} onDone={load} />)}</ul></>}
        </>
      )}
    </section>
  );
}
