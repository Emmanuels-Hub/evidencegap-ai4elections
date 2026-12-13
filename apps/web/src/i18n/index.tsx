import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { GLOSSARY } from "../glossary";
import type { Key } from "./en";
import { DICTS, LANGS, REVIEW_STATUS, coverageOf, isTranslated, translate, type Lang } from "./core";
export { DICTS, LANGS, REVIEW_STATUS, coverageOf, isTranslated, translate };
export type { Lang };

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (key: Key | string, vars?: Record<string, string | number>) => string; term: (k: string) => { term: string; short: string; example?: string } }
const I18n = createContext<Ctx>({ lang: "en", setLang: () => undefined, t: (k, v) => translate("en", k, v), term: (k) => GLOSSARY[k] ?? { term: k, short: "" } });

const readLang = (): Lang => { try { const v = localStorage.getItem("eg.lang"); return LANGS.some((l) => l.code === v) ? (v as Lang) : "en"; } catch { return "en"; } };

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readLang);
  const setLang = useCallback((l: Lang) => { setLangState(l); try { localStorage.setItem("eg.lang", l); } catch { /* preference lasts for this visit only */ } }, []);
  useEffect(() => { document.documentElement.lang = LANGS.find((l) => l.code === lang)?.htmlLang ?? "en"; }, [lang]);
  const value = useMemo<Ctx>(() => ({
    lang, setLang,
    t: (key, vars) => translate(lang, key, vars),
    term: (k) => {
      const g = GLOSSARY[k] ?? { term: k, short: "" };
      if (lang === "en") return g;
      const d = DICTS[lang] as Record<string, string | undefined>;
      const example = d[`g.${k}.example`];
      return { term: d[`g.${k}.term`] ?? g.term, short: d[`g.${k}.short`] ?? g.short, ...(example ? { example } : {}) };
    },
  }), [lang, setLang]);
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}
export const useI18n = () => useContext(I18n);
export const useT = () => useContext(I18n).t;
