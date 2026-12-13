import { CircleHelp, Type } from "lucide-react";
import { GLOSSARY } from "./glossary";
import { LANGS, REVIEW_STATUS, coverageOf, useI18n } from "./i18n";
import { ListenButton, VoiceTable } from "./Listen";

/** Help page: what the words mean, in one place, plus display settings that stay on this device. */
export function HelpPanel({ largeText, onLargeText, onShowGuide }: { largeText: boolean; onLargeText: (v: boolean) => void; onShowGuide: () => void }) {
  const { t, term, lang } = useI18n();
  const entries = Object.keys(GLOSSARY).map((k) => [k, term(k)] as const).sort((a, b) => a[1].term.localeCompare(b[1].term));
  return (
    <section aria-label="Help">
      <h2><CircleHelp size={22} aria-hidden="true" className="text-brand" />{t("help.title")}</h2>
      <p className="small muted">{t("help.intro")}</p>
      <div className="fields">
        <label className="switch"><input type="checkbox" checked={largeText} onChange={(e) => onLargeText(e.target.checked)} /><Type size={18} aria-hidden="true" />{t("help.largeText")}</label>
        <button onClick={onShowGuide}>{t("help.showGuide")}</button>
      </div>
      <h3>{t("help.words")}</h3>
      <dl className="glossary">
        {entries.map(([key, g]) => (
          <div key={key} id={`term-${key}`}>
            <dt>{g.term}</dt>
            <dd>{g.short}{g.example ? <> <em>For example: {g.example}</em></> : null} <ListenButton text={`${g.term}. ${g.short}`} /></dd>
          </div>
        ))}
      </dl>
      <h3>{t("listen.voices.title")}</h3>
      <p className="small muted">{t("listen.voices.intro")}</p>
      <VoiceTable />
      <p className="small muted">{t("listen.voices.hint")}</p>
      <h3>Languages</h3>
      <p className="small muted">{lang === "en" ? "English is the source. " : ""}Every other language is a draft written with an AI tool until a native speaker has checked it. Nobody has signed off any language yet.</p>
      <div className="scroll" role="region" aria-label="Language status" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Language</th><th scope="col">Status</th><th scope="col">Interface text translated</th></tr></thead>
          <tbody>{LANGS.map((l) => { const c = coverageOf(l.code); return <tr key={l.code}><td>{l.name}</td><td>{REVIEW_STATUS[l.code].status === "source" ? "Source" : REVIEW_STATUS[l.code].status === "reviewed" ? "Reviewed by a native speaker" : "Draft, not reviewed"}</td><td>{c.done} of {c.total}</td></tr>; })}</tbody>
        </table>
      </div>
    </section>
  );
}
