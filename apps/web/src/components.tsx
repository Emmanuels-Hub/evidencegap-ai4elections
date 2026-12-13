import { useEffect, useId, useState, type ReactNode } from "react";
import { BookOpen, CircleHelp, Info, X } from "lucide-react";
import { GLOSSARY } from "./glossary";
import { useI18n } from "./i18n";
import { Lottie } from "./Lottie";
import { ListenButton } from "./Listen";

/** A "?" button that opens a short plain-language explanation next to the word. Keyboard and screen-reader friendly. */
export function InfoTip({ term }: { term: keyof typeof GLOSSARY }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { t, term: lookup } = useI18n();
  const g = lookup(term as string);
  return (
    <span className="infotip">
      <button type="button" className="infotip-btn" aria-expanded={open} aria-controls={id} aria-label={t("tip.label", { term: g.term })} onClick={() => setOpen((o) => !o)}>
        <CircleHelp size={16} aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="note" className="infotip-body">
          <strong>{g.term}.</strong> {g.short}{g.example ? <> <em>For example: {g.example}</em></> : null}
          <ListenButton text={`${g.term}. ${g.short}`} />
          <button type="button" className="infotip-close" aria-label={t("tip.close")} onClick={() => setOpen(false)}><X size={14} aria-hidden="true" /></button>
        </span>
      )}
    </span>
  );
}

/** A heading or label word with its explanation attached. */
export function Term({ term, children }: { term: keyof typeof GLOSSARY; children: ReactNode }) {
  return <span className="term">{children}<InfoTip term={term} /></span>;
}

export function Callout({ tone = "info", icon, children }: { tone?: "info" | "warn"; icon?: ReactNode; children: ReactNode }) {
  return <div className={`callout ${tone}`} role="note"><span aria-hidden="true">{icon ?? <Info size={18} />}</span><div>{children}</div></div>;
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return <div className="empty" role="status">{icon ?? <Lottie name="empty" size={72} loop />}<strong>{title}</strong>{children && <p className="m-0">{children}</p>}</div>;
}

/* ---------------- preferences kept on this device only (never sent anywhere) ---------------- */
const safe = {
  get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable: preference lasts for this visit only */ } },
};

export function useLargeText(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => safe.get("eg.largeText") === "1");
  useEffect(() => { document.documentElement.classList.toggle("large-text", on); safe.set("eg.largeText", on ? "1" : "0"); }, [on]);
  return [on, setOn];
}

/** First-run guide: dismissed once, per device; always reachable again from Help. */
export function useGuideDismissed(): [boolean, (v: boolean) => void] {
  const [done, setDone] = useState(() => safe.get("eg.guideDone") === "1");
  return [done, (v) => { safe.set("eg.guideDone", v ? "1" : "0"); setDone(v); }];
}

export function FirstRunGuide({ role, onClose }: { role: string; onClose: () => void }) {
  const { t } = useI18n();
  const r = ["contributor", "analyst", "reviewer", "admin"].includes(role) ? role : "analyst";
  return (
    <section aria-label="Welcome guide" className="guide">
      <h2><BookOpen size={22} aria-hidden="true" className="text-brand" />{t("guide.title")}</h2>
      <p className="small muted">{t("guide.intro")}</p>
      <ListenButton text={[t("guide.intro"), ...[1, 2, 3].map((i) => `${t(`guide.${r}.${i}.title`)}. ${t(`guide.${r}.${i}.text`)}`)].join(" ")} />
      <ol className="steps">
        {[1, 2, 3].map((i) => <li key={i}><span className="step-n" aria-hidden="true">{i}</span><div><strong>{t(`guide.${r}.${i}.title`)}</strong><p className="m-0">{t(`guide.${r}.${i}.text`)}</p></div></li>)}
      </ol>
      <button className="primary" onClick={onClose}>{t("guide.start")}</button>
    </section>
  );
}
