import { en, type Dict } from "./en";
import { ha } from "./ha";
import { ig } from "./ig";
import { pcm } from "./pcm";
import { yo } from "./yo";

export type Lang = "en" | "pcm" | "ha" | "yo" | "ig";
export const LANGS: Array<{ code: Lang; name: string; htmlLang: string }> = [
  { code: "en", name: "English", htmlLang: "en" },
  { code: "pcm", name: "Naijá (Pidgin)", htmlLang: "pcm" },
  { code: "ha", name: "Hausa", htmlLang: "ha" },
  { code: "yo", name: "Yorùbá", htmlLang: "yo" },
  { code: "ig", name: "Igbo", htmlLang: "ig" },
];

/**
 * Review status of each translation. A language is "reviewed" ONLY after a native speaker has signed it off, which must be
 * recorded here with who and when. Until then every non-English language is a draft and the interface says so.
 * Nobody has signed off any language yet.
 */
export const REVIEW_STATUS: Record<Lang, { status: "source" | "draft" | "reviewed"; reviewedBy?: string; reviewedOn?: string }> = {
  en: { status: "source" }, pcm: { status: "draft" }, ha: { status: "draft" }, yo: { status: "draft" }, ig: { status: "draft" },
};

export const DICTS: Record<Lang, Dict> = { en, pcm, ha, yo, ig };

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const raw = (DICTS[lang] as Record<string, string | undefined>)[key] ?? (en as Record<string, string>)[key] ?? key;
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
}
export const isTranslated = (lang: Lang, key: string) => lang === "en" || (DICTS[lang] as Record<string, string | undefined>)[key] !== undefined;

/** Share of English interface strings that exist in a language (glossary entries are counted separately). */
export function coverageOf(lang: Lang): { done: number; total: number } {
  const keys = Object.keys(en);
  return { done: keys.filter((k) => isTranslated(lang, k)).length, total: keys.length };
}

