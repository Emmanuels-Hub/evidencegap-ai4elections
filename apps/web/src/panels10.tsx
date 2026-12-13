import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Flag, Hourglass, Send, UserRoundCheck } from "lucide-react";
import type { Complaint, ComplaintListResponse } from "@evidencegap/contracts";
import { ApiError, listComplaints, sendComplaint, updateComplaint } from "./api";
import { poll } from "./poll";
import { useI18n } from "./i18n";
import { showToast } from "./toast";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");
const KINDS = ["wrong_result", "harmful_or_private", "translation", "bug", "other"] as const;
const ABOUT = ["none", "evidence", "triage", "assessment", "translation", "screen"] as const;

function Row({ c, canManage, onDone }: { c: Complaint; canManage: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = (action: "take" | "resolve" | "not_actionable") => {
    setBusy(true); setMsg(null);
    updateComplaint(c.id, { action, ...(reason.trim() ? { reason: reason.trim() } : {}), expectedVersion: c.version })
      .then(() => { setReason(""); showToast(t("toast.saved")); onDone(); }).catch((e) => setMsg(errText(e))).finally(() => setBusy(false));
  };
  const closed = c.state === "resolved" || c.state === "not_actionable";
  const Icon = closed ? CircleCheck : c.state === "in_review" ? UserRoundCheck : Hourglass;
  return (
    <li>
      <p className="m-0">{c.message}</p>
      <div className="verdict">
        <span className={`chip ${closed ? "support" : c.state === "in_review" ? "" : "warn"}`}><Icon size={14} aria-hidden="true" />{t(`problems.state.${c.state}`)}</span>
        <span className="small muted">{t(`problems.kind.${c.kind}`)} · {new Date(c.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
      </div>
      {c.decisionReason && <p className="small"><strong>{t("problems.answer")}:</strong> {c.decisionReason}</p>}
      {canManage && !closed && (
        <div className="fields">
          {c.state === "open" && <button disabled={busy} onClick={() => act("take")}>{t("problems.take")}</button>}
          <label className="grow">{t("problems.reason")}<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>
          <div>
            <button className="primary" disabled={busy || !reason.trim()} onClick={() => act("resolve")}>{t("problems.resolve")}</button>
            <button disabled={busy || !reason.trim()} onClick={() => act("not_actionable")}>{t("problems.close")}</button>
          </div>
        </div>
      )}
      {msg && <p role="alert">{msg}</p>}
    </li>
  );
}

/** Any signed-in person can say that a result is wrong, harmful, private or badly translated. Reviewers answer; the answer is shown to the person. */
export function ProblemsPanel() {
  const { t } = useI18n();
  const [data, setData] = useState<ComplaintListResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("wrong_result");
  const [about, setAbout] = useState<(typeof ABOUT)[number]>("none");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const keyRef = useRef(crypto.randomUUID()); // one key per logical report: a retry after a network error never files it twice
  const load = useCallback(() => { listComplaints().then((r) => { setData(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); return poll(load, 10000); }, [load]);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    sendComplaint({ kind, message: message.trim(), ...(about !== "none" ? { subjectType: about } : {}) }, keyRef.current)
      .then(() => { keyRef.current = crypto.randomUUID(); setMessage(""); setMsg({ kind: "ok", text: t("problems.sent") }); load(); })
      .catch((er) => setMsg({ kind: "error", text: errText(er) })) // the words stay in the box so nothing typed is lost
      .finally(() => setBusy(false));
  };

  return (
    <section aria-label="Report a problem" className="workbench">
      <h2><Flag size={22} aria-hidden="true" className="text-brand" />{t("problems.title")}</h2>
      <p className="small muted">{t("problems.intro")}</p>
      <form onSubmit={send} className="fields wb-side">
        <label>{t("problems.kind")}
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{KINDS.map((k) => <option key={k} value={k}>{t(`problems.kind.${k}`)}</option>)}</select>
        </label>
        <label>{t("problems.about")}
          <select value={about} onChange={(e) => setAbout(e.target.value as typeof about)}>{ABOUT.map((k) => <option key={k} value={k}>{t(`problems.about.${k}`)}</option>)}</select>
        </label>
        <label className="wide">{t("problems.message")}<textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={1000} required /></label>
        <div><button type="submit" className="primary" disabled={busy || !message.trim()}><Send size={16} aria-hidden="true" />{t("problems.send")}</button></div>
        {msg && <p role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p>}
      </form>
      {err && <div role="alert">{err} <button onClick={load}>Retry</button></div>}
      {!data && !err && <div role="status" aria-label="Loading" className="grid gap-3"><div className="skeleton w-2/3" /><div className="skeleton w-1/2" /></div>}
      {data && (
        <div>
          <h3>{data.canManage ? t("problems.queue") : t("problems.mine")}</h3>
          {data.items.length === 0 && <p className="empty">{t("problems.empty")}</p>}
          <ul className="cards">{data.items.map((c) => <Row key={c.id + c.version} c={c} canManage={data.canManage} onDone={load} />)}</ul>
        </div>
      )}
    </section>
  );
}
