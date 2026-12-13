import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/source-serif-4";
import "./styles.css";
import { ClipboardCheck, CircleAlert, CircleCheck, FileText, GitCompareArrows, Inbox, LayoutDashboard, ListChecks, LoaderCircle, CircleHelp, Flag, Languages, LogOut, Map as MapIcon, CloudUpload, Scale, ScrollText, Send, ShieldCheck, Trash2, Users, type LucideIcon } from "lucide-react";
import { Component, StrictMode, useCallback, useEffect, useRef, useState, type ErrorInfo, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import {
  ProjectSummaryResponseSchema, HealthLiveSchema,
  type ProjectSummaryResponse, type HealthLive, type EvidenceSummary, type EvidenceDetail, type OriginKind, type Relationship, type Role,
} from "@evidencegap/contracts";
import { auth, emulated } from "./firebase";
import { ClaimsPanel, CoveragePanel, PlanPanel, atLeast } from "./panels";
import { EligibilityControls, RelationshipsPanel, TasksPanel } from "./panels3";
import { ConclusionsPanel } from "./panels4";
import { AuditPanel } from "./panels5";
import { DeleteControls, DeletionsPanel } from "./panels6";
import { MembersPanel } from "./panels7";
import { TriagePanel } from "./panels8";
import { HelpPanel } from "./panels9";
import { ProblemsPanel } from "./panels10";
import { LANGS, REVIEW_STATUS, I18nProvider, translate, useI18n } from "./i18n";
const translateEn = (k: string) => translate("en", k);
import { Lottie } from "./Lottie";
import { ListenButton } from "./Listen";
import { speechLangOf } from "./speechCore";
import { Toaster } from "./toast";
import { Callout, EmptyState, FirstRunGuide, InfoTip, useGuideDismissed, useLargeText } from "./components";
import { poll } from "./poll";
import { clearDeviceDrafts, dequeue as _dq, enqueue, flushQueue, loadDraft, queueLength, saveDraft, useOnline } from "./drafts";
import { ApiError, ORG, PROJECT, getEvidence, listEvidence, retryJob, submitFile, submitText } from "./api";

const STATUS_CHIP: Record<EvidenceSummary["status"], { cls: string; Icon: LucideIcon }> = {
  received: { cls: "", Icon: Inbox }, quarantined: { cls: "warn", Icon: ShieldCheck }, extracting: { cls: "", Icon: LoaderCircle },
  ready: { cls: "support", Icon: CircleCheck }, failed: { cls: "conflict", Icon: CircleAlert },
};
function StatusChip({ status }: { status: EvidenceSummary["status"] }) {
  const { t } = useI18n();
  const { cls, Icon } = STATUS_CHIP[status];
  return <span className={`chip ${cls}`}><Icon size={14} aria-hidden="true" className={status === "extracting" ? "animate-spin" : ""} />{t(`status.${status}`)}</span>;
}
const KNOWN_ERRORS = new Set(["extraction_unsupported", "invalid_utf8", "contains_nul", "checksum_mismatch", "blob_read_failed", "blob_missing", "text_too_long", "empty"]);

/* ------------------------------------------------------------------ routing (hash routes, role-aware) */

interface NavItem { path: string; key: string; contributorKey?: string; min: Role; icon: LucideIcon }
const NAV: NavItem[] = [
  { path: "overview", key: "nav.overview", min: "analyst", icon: LayoutDashboard },
  { path: "evidence", key: "nav.evidence", contributorKey: "nav.evidence.contributor", min: "contributor", icon: FileText },
  { path: "triage", key: "nav.triage", min: "analyst", icon: ListChecks },
  { path: "conclusions", key: "nav.conclusions", min: "analyst", icon: Scale },
  { path: "related", key: "nav.related", min: "analyst", icon: GitCompareArrows },
  { path: "tasks", key: "nav.tasks", contributorKey: "nav.tasks.contributor", min: "contributor", icon: ClipboardCheck },
  { path: "audit", key: "nav.audit", min: "reviewer", icon: ScrollText },
  { path: "plan", key: "nav.plan", min: "admin", icon: MapIcon },
  { path: "members", key: "nav.members", min: "admin", icon: Users },
  { path: "deletions", key: "nav.deletions", min: "admin", icon: Trash2 },
];

function useHashRoute(): string {
  const read = () => location.hash.replace(/^#\/?/, "");
  const [route, setRoute] = useState(read);
  useEffect(() => { const f = () => setRoute(read()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return route;
}
const go = (path: string) => { location.hash = "#/" + path; };

/* ------------------------------------------------------------------ evidence screens */

function IntakeForm({ onSubmitted }: { onSubmitted: (id: string) => void }) {
  const { t, lang } = useI18n();
  const [reportLanguage, setReportLanguage] = useState<string>(lang === "en" ? "en" : lang);
  const [mode, setMode] = useState<"text" | "file">("text");
  const [text, setText] = useState(loadDraft); // an unsent draft survives a reload, a crash or a failed send
  const [queued, setQueued] = useState(queueLength());
  const [file, setFile] = useState<File | null>(null);
  const [pseudonym, setPseudonym] = useState("observer-1");
  const [originKind, setOriginKind] = useState<OriginKind>("observer_report");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // One idempotency key per logical submission: a retry after a network error replays instead of duplicating.
  const key = useRef(crypto.randomUUID());

  useEffect(() => { saveDraft(mode === "text" ? text : ""); }, [text, mode]);
  useEffect(() => { const t = setInterval(() => setQueued(queueLength()), 2000); return () => clearInterval(t); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "text" && !navigator.onLine) {
      // Offline: keep the report on this device with its idempotency key; App sends it when the connection returns.
      enqueue({ key: key.current, text, pseudonym, originKind, reportLanguage });
      key.current = crypto.randomUUID(); setText(""); setQueued(queueLength());
      setMsg({ kind: "ok", text: "You are offline. Your report is saved on this device and will be sent when you are back online." });
      return;
    }
    setBusy(true); setMsg(null);
    try {
      const meta = { pseudonym, originKind, reportLanguage };
      const r = mode === "text" ? await submitText(text, meta, key.current) : await submitFile(file!, meta, key.current);
      setMsg({ kind: "ok", text: r.duplicate ? t("intake.duplicate") : t("intake.ok") });
      key.current = crypto.randomUUID(); setText(""); setFile(null); // the draft is cleared only after a successful save
      if (!r.duplicate) onSubmitted(r.evidenceId);
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof ApiError ? `${err.message} (${err.status})` : t("err.network") });
    } finally { setBusy(false); }
  }

  const disabled = busy || (mode === "file" && !file);
  return (
    <section aria-label="Submit evidence">
      <h2><Send size={22} aria-hidden="true" className="text-brand" />{t("intake.title")}</h2>
      {queued > 0 && <Callout tone="warn" icon={<CloudUpload size={18} />}>{t("intake.queued", { count: queued })}</Callout>}
      <form onSubmit={submit} className="intake">
        <fieldset>
          <legend>{t("intake.type")}</legend>
          <label><input type="radio" name="mode" checked={mode === "text"} onChange={() => setMode("text")} />{t("intake.text")}</label>
          <label><input type="radio" name="mode" checked={mode === "file"} onChange={() => setMode("file")} />{t("intake.file")}</label>
        </fieldset>
        {mode === "text"
          ? <label>{t("intake.reportText")}<textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} required /><span className="small muted hint">{t("intake.hint")}</span></label>
          : <label>File<input type="file" accept=".txt,.pdf,.png,.jpg,.jpeg,text/plain,application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required /></label>}
        <label><span>{t("intake.pseudonym")} <InfoTip term="pseudonym" /></span><input value={pseudonym} onChange={(e) => setPseudonym(e.target.value)} maxLength={64} required /></label>
        <label>{t("intake.origin")}
          <select value={originKind} onChange={(e) => setOriginKind(e.target.value as OriginKind)}>
            <option value="observer_report">Observer report</option><option value="official_document">Official document</option>
            <option value="media">Media</option><option value="other">Other</option>
          </select>
        </label>
        <label>{t("intake.language")}
          <select value={reportLanguage} onChange={(e) => setReportLanguage(e.target.value)}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            <option value="other">Other / Beste / Wani / Ọzọ</option>
          </select>
        </label>
        <div>
          <button type="submit" disabled={disabled} aria-describedby={mode === "file" && !file ? "submit-hint" : undefined}><Send size={16} aria-hidden="true" />{busy ? t("intake.submitting") : t("intake.submit")}</button>
          {mode === "file" && !file && <span id="submit-hint" className="small muted">{" "}{t("intake.fileHint")}</span>}
        </div>
        {msg && <p role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p>}
      </form>
    </section>
  );
}

function EvidenceDetailView({ id, role, onChanged }: { id: string; role: Role; onChanged: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState<EvidenceDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => { getEvidence(id).then((r) => { setD(r); setErr(null); }).catch((e) => setErr(e instanceof ApiError ? e.message : "Could not load")); }, [id]);
  useEffect(() => { setD(null); setErr(null); load(); }, [load]);
  useEffect(() => {
    if (!d) return;
    const claimsPending = d.status === "ready" && (!d.claimsJob || d.claimsJob.status === "queued" || d.claimsJob.status === "running");
    if (!claimsPending && (d.status === "ready" || d.status === "failed")) return;
    const t = setTimeout(load, 2000); // poll while processing
    return () => clearTimeout(t);
  }, [d, load]);
  const wasPending = useRef(false);
  useEffect(() => { if (d?.eligibility === "deletion_pending") wasPending.current = true; }, [d]);
  useEffect(() => {
    if (d?.eligibility !== "deletion_pending") return;
    return poll(load, 3000); // the purge runs in the background; watch it finish
  }, [d?.eligibility, load]);
  if (err) return wasPending.current ? <p role="status">{t("evd.deleted")}</p> : <div role="alert">{err} <button onClick={load}>{t("evd.retry")}</button></div>;
  if (!d) return <p role="status">{t("evd.loading")}</p>;
  return (
    <section aria-label="Evidence detail">
      <h2><FileText size={22} aria-hidden="true" className="text-brand" />{t("evd.heading", { id: d.id.slice(0, 8) })}</h2>
      {d.eligibility === "deletion_pending" && <p role="status" className="notice">{t("evd.pendingDeletion")}</p>}
      <p>{t("evd.status")}: <strong>{t(`status.${d.status}`)}</strong> · {t("evd.eligibility")}: {d.eligibility} · {t("evd.source")}: {d.sourcePseudonym} (<em>{t("evd.unverified")}</em>)</p>
      <p>{t("evd.meta", { mime: d.mime, size: d.sizeBytes, received: new Date(d.receivedAt).toLocaleString([], { timeZoneName: "short" }) })}{d.eventTime ? t("evd.metaEvent", { time: new Date(d.eventTime).toLocaleString([], { timeZoneName: "short" }) }) : ""}</p>
      {d.job?.status === "failed" && (
        <div role="alert">
          {KNOWN_ERRORS.has(d.job.errorCode ?? "") ? t(`err.${d.job.errorCode}`) : t("err.processing")}{" "}
          <button onClick={() => retryJob(d.job!.id).then(() => { load(); onChanged(); })}>{t("evd.retry")}</button>
        </div>
      )}
      {d.currentRevision
        ? <><h3>{t("evd.sourceText", { n: d.currentRevision.sequence })}</h3><pre tabIndex={0} aria-label={t("evd.sourceTextAria")}>{d.currentRevision.text}</pre><ListenButton text={d.currentRevision.text} lang={speechLangOf(d.reportLanguage) ?? "en"} /></>
        : <p>{t("evd.noText")}</p>}
      <p className="small muted">SHA-256 {d.sha256}</p>
      <EligibilityControls evidence={d} role={role} onChanged={() => { load(); onChanged(); }} />
      <DeleteControls evidence={d} role={role} onRequested={() => { load(); onChanged(); }} />
      <ClaimsPanel evidence={d} role={role} onChanged={() => { load(); onChanged(); }} />
    </section>
  );
}

function EvidenceList({ refreshKey, selected, role }: { refreshKey: number; selected: string | null; role: Role }) {
  const { t } = useI18n();
  const [items, setItems] = useState<EvidenceSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const run = () => listEvidence().then((r) => { if (!cancelled) { setItems(r.items); setErr(null); } }).catch(() => { if (!cancelled) setErr("Could not load evidence."); });
    run();
    const stop = poll(run, 10000); // visibility-aware: nothing is requested while the tab is hidden
    return () => { cancelled = true; stop(); };
  }, [refreshKey, tick]);
  return (
    <section aria-label="Evidence list">
      <h2><FileText size={22} aria-hidden="true" className="text-brand" />{role === "contributor" ? t("list.mine") : t("list.evidence")}</h2>
      {err && <div role="alert">{err} <button onClick={() => setTick((n) => n + 1)}>Retry</button></div>}
      {!items && !err && <div role="status" aria-label="Loading evidence" className="grid gap-3"><div className="skeleton w-3/4" /><div className="skeleton w-1/2" /><div className="skeleton w-2/3" /></div>}
      {items && items.length === 0 && <EmptyState title={t("list.empty")}>{t("list.emptyHint")}</EmptyState>}
      {items && items.length > 0 && (
        <div className="scroll" role="region" aria-label="Evidence table" tabIndex={0}>
          <table>
            <caption className="sr-only">{t("list.caption")}</caption>
            <thead><tr><th scope="col">{t("list.col.id")}</th><th scope="col">{t("list.col.source")}</th><th scope="col">{t("list.col.type")}</th><th scope="col">{t("list.col.status")}</th></tr></thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id} aria-selected={e.id === selected}>
                  <td><a href={`#/evidence/${e.id}`} aria-label={`Open evidence ${e.id.slice(0, 8)}`}>{e.id.slice(0, 8)}</a></td>
                  <td>{e.sourcePseudonym}</td><td>{e.mime}</td><td><StatusChip status={e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ shell */

/** Decorative: a field of cells that fills in against an expected list, with a few left open. Not data. */
function TallyPreview() {
  const { t } = useI18n();
  const open = new Set([5, 11, 14, 22, 27, 33, 36]);
  return (
    <figure className="tally-preview">
      <div className="field" aria-hidden="true">
        {Array.from({ length: 40 }, (_, i) => <i key={i} className={open.has(i) ? "gap" : ""} style={{ "--i": i } as React.CSSProperties} />)}
      </div>
      <figcaption className="small muted">{t("signin.illustration")}</figcaption>
    </figure>
  );
}

/** One plain sentence saying what this screen is for, written for people who are not engineers. */
function ScreenIntro({ item, role }: { item: NavItem; role: Role }) {
  const { t } = useI18n();
  const key = role === "contributor" && item.contributorKey ? `purpose.${item.path}.contributor` : `purpose.${item.path}`;
  return <div className="screen-intro"><span className="icon-badge"><item.icon size={22} aria-hidden="true" /></span><p>{t(key)}</p><ListenButton text={t(key)} /></div>;
}

function SignIn({ onError, error }: { onError: (m: string | null) => void; error: string | null }) {
  const { t } = useI18n();
  const [email, setEmail] = useState("reviewer@demo.test");
  const [password, setPassword] = useState("");
  return (
    <div className="signin">
      <div className="pitch">
        <div className="brand-mark mb-5 !h-12 !w-12 !rounded-xl"><ShieldCheck size={26} aria-hidden="true" /></div>
        <h1>{t("signin.pitchTitle")}</h1>
        <p>{t("signin.pitchText")}</p>
        <TallyPreview />
      </div>
      <section aria-label="Sign in">
        <h2>{t("signin.title")}</h2>
        <form onSubmit={(e) => { e.preventDefault(); onError(null); signInWithEmailAndPassword(auth, email, password).catch(() => onError("Sign-in failed. Check your email and password.")); }}>
          <label>{t("signin.email")}<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="username" required /></label>
          <label>{t("signin.password")}<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" required /></label>
          <div><button type="submit">{t("signin.submit")}</button></div>
        </form>
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  );
}

function App() {
  const { t, lang, setLang } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [health, setHealth] = useState<HealthLive | null>(null);
  const [summary, setSummary] = useState<ProjectSummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [taskFrom, setTaskFrom] = useState<Relationship | null>(null);
  const route = useHashRoute();
  const [largeText, setLargeText] = useLargeText();
  const [guideDone, setGuideDone] = useGuideDismissed();
  const online = useOnline();
  const mainRef = useRef<HTMLElement>(null);
  const lastRoute = useRef<string | null>(null);
  const autoRedirect = useRef(false);

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  // Reports saved while offline are sent as soon as the connection is back, and retried every few seconds until the server accepts them
  // (a first attempt can fail while the network settles). Each carries its own Idempotency-Key, so a retry can never file one twice.
  useEffect(() => {
    if (!online || !user) return;
    const run = () => {
      if (queueLength() === 0) return;
      void flushQueue((r) => submitText(r.text, { pseudonym: r.pseudonym, originKind: r.originKind as OriginKind, ...(r.reportLanguage ? { reportLanguage: r.reportLanguage } : {}) }, r.key)).then((n) => { if (n > 0) setRefreshKey((k) => k + 1); });
    };
    run();
    const timer = setInterval(run, 6000);
    return () => clearInterval(timer);
  }, [online, user]);
  useEffect(() => {
    fetch("/api/v1/health/live").then((r) => r.json()).then((j) => setHealth(HealthLiveSchema.parse(j))).catch(() => setError("Service unreachable"));
  }, []);
  useEffect(() => {
    setSummary(null);
    if (!user) return;
    void (async () => {
      let token: string;
      try { token = await user.getIdToken(); } catch (e) {
        // Only a dead session signs the person out; a network blip must not.
        const code = (e as { code?: string }).code ?? "";
        if (/invalid-refresh-token|user-token-expired|user-disabled|user-not-found|invalid-user-token/.test(code)) { await signOut(auth); setError("Your session has expired. Sign in again."); } else setError("Could not reach the service. Try again in a moment.");
        return;
      }
      const r = await fetch("/api/v1/organisations/" + ORG + "/projects/" + PROJECT, { headers: { Authorization: "Bearer " + token } });
      if (r.status === 404) { setError("Project not found or you are not a member."); return; }
      if (!r.ok) { setError("Could not load project."); return; }
      setError(null);
      setSummary(ProjectSummaryResponseSchema.parse(await r.json()));
    })();
  }, [user]);

  const role = summary?.role ?? null;
  const allowed = role ? NAV.filter((n) => atLeast(role, n.min)) : [];
  const [section, id] = route.split("/");
  const current = allowed.find((n) => n.path === section);
  const onHelp = section === "help";
  const onProblems = section === "problems";

  // Unknown or forbidden routes go to the role's home view.
  useEffect(() => {
    if (!role || current || onHelp || onProblems) return;
    autoRedirect.current = true; // not a user navigation: do not move focus for it
    go(allowed[0] && role === "contributor" ? "evidence" : "overview");
  }, [role, current, allowed, onHelp, onProblems]);

  useEffect(() => { document.title = onHelp ? "Help · EvidenceGap" : onProblems ? `${t("nav.problems")} · EvidenceGap` : current && role ? `${t(role === "contributor" && current.contributorKey ? current.contributorKey : current.key)} · EvidenceGap` : "EvidenceGap"; }, [current, role, t]);

  // Move focus to the main region ONLY when the user navigates to another view. Never on first load, when the project
  // finishes loading, or on the automatic redirect: that would steal the user's place and break the natural Tab order.
  useEffect(() => {
    if (lastRoute.current === null) { lastRoute.current = route; return; }
    if (lastRoute.current === route) return;
    lastRoute.current = route;
    if (autoRedirect.current) { autoRedirect.current = false; return; }
    mainRef.current?.focus();
  }, [route]);

  const bump = () => setRefreshKey((k) => k + 1);
  const view = (() => {
    if (role && section === "problems") return <ProblemsPanel />;
    if (role && section === "help") return <HelpPanel largeText={largeText} onLargeText={setLargeText} onShowGuide={() => { setGuideDone(false); go(role === "contributor" ? "evidence" : "overview"); }} />;
    if (!role || !current) return null;
    switch (current.path) {
      case "overview": return <CoveragePanel role={role} refreshKey={refreshKey} onChanged={bump} />;
      case "plan": return <PlanPanel onCommitted={() => { bump(); go("overview"); }} />;
      case "triage": return <TriagePanel role={role} />;
      case "conclusions": return <ConclusionsPanel role={role} />;
      case "related": return <RelationshipsPanel role={role} onTask={(r) => { setTaskFrom(r); go("tasks"); }} />;
      case "tasks": return <TasksPanel role={role} prefill={taskFrom} onPrefillUsed={() => setTaskFrom(null)} />;
      case "audit": return <AuditPanel />;
      case "members": return <MembersPanel />;
      case "deletions": return <DeletionsPanel />;
      case "evidence": return (
        <div className={id ? "split has-detail" : "split"}>
          <div className="split-main">
            <IntakeForm onSubmitted={(newId) => { bump(); go(`evidence/${newId}`); }} />
            <EvidenceList refreshKey={refreshKey} selected={id ?? null} role={role} />
          </div>
          {id && <div className="split-detail"><EvidenceDetailView id={id} role={role} onChanged={bump} /></div>}
        </div>
      );
      default: return null;
    }
  })();

  return (
    <>
      <Toaster />
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>{t("nav.skip")}</a>
      <div className="banner" role="status">
        {!health ? "Checking service…" : <>
          <span className="chip">{health.synthetic ? "SYNTHETIC DATA" : "Live data"}</span>
          <span>AI provider: {health.providerMode === "mock" ? "MOCK (deterministic, not a real model)" : "live"}{emulated ? " · local emulators" : ""}</span>
        </>}
      </div>
      <div className={user ? "shell" : "shell shell-anon"}>
        <header className="sidebar">
          <div className="brand"><span className="brand-mark"><ShieldCheck size={20} aria-hidden="true" /></span>EvidenceGap</div>
          {user && role && <p className="who">{t("shell.signedIn", { role: "\u0000", project: summary!.projectId }).split("\u0000").flatMap((part, i, arr) => (i < arr.length - 1 ? [part, <strong key={i}>{role}</strong>] : [part]))}</p>}
          {user && role && (
            <nav aria-label={t("nav.project")}>
              <ul>{allowed.map((n) => <li key={n.path}><a href={`#/${n.path}`} aria-current={current?.path === n.path ? "page" : undefined}><n.icon size={18} aria-hidden="true" />{t(role === "contributor" && n.contributorKey ? n.contributorKey : n.key)}</a></li>)}</ul>
            </nav>
          )}
          {user && (
            <div className="sidebar-foot">
              <label className="lang-pick"><span className="sr-only">{t("lang.label")}</span><Languages size={16} aria-hidden="true" /><select aria-label={t("lang.label")} value={lang} onChange={(e) => setLang(e.target.value as typeof lang)}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label>
              <a className="help-link" href="#/problems" aria-current={onProblems ? "page" : undefined}><Flag size={16} aria-hidden="true" />{t("nav.problems")}</a>
              <a className="help-link" href="#/help" aria-current={onHelp ? "page" : undefined}><CircleHelp size={16} aria-hidden="true" />{t("nav.help")}</a>
              <button onClick={() => { clearDeviceDrafts(); void signOut(auth); }}><LogOut size={16} aria-hidden="true" />{t("nav.signout")}</button>
            </div>
          )}
        </header>
        <main id="main" ref={mainRef} tabIndex={-1} className="content">
          {lang !== "en" && REVIEW_STATUS[lang].status !== "reviewed" && (
            <Callout tone="warn"><p className="m-0" lang={lang}>{t("lang.draftNotice")}</p><p className="m-0 small" lang="en">{translateEn("lang.draftNotice")} {translateEn("lang.partialNotice")}</p></Callout>
          )}
          {user && !online && <Callout tone="warn" icon={<Lottie name="offline" size={40} />}>{t("shell.offline")}</Callout>}
          {role && !guideDone && !onHelp && (section === "overview" || section === "evidence" || section === "") && <FirstRunGuide role={role} onClose={() => setGuideDone(true)} />}
          {role && current && !onHelp && <ScreenIntro item={current} role={role} />}
          {error && user && <div role="alert">{error}</div>}
          {!user ? <SignIn onError={setError} error={error} /> : !summary ? (error ? null : <p role="status" className="inline-flex items-center gap-2"><Lottie name="loading" size={36} loop />{t("shell.loadingProject")}</p>) : <div className="view" key={current?.path ?? route}>{view}</div>}
          <p className="lede safety-strip">{t("shell.lede")}</p>
        </main>
      </div>
    </>
  );
}

/** A render error must never leave a blank page: say what happened, keep the user's data safe on the server, offer a reload. */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(error: Error, _info: ErrorInfo) { console.error("render error:", error.message); }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="content" id="main">
        <div role="alert">
          <h1>Something went wrong</h1>
          <p>This screen could not be displayed. Nothing you submitted was lost; it is stored on the server.</p>
          <button onClick={() => location.reload()}>Reload</button>
        </div>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(<StrictMode><ErrorBoundary><I18nProvider><App /></I18nProvider></ErrorBoundary></StrictMode>);
