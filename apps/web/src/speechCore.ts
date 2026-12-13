/**
 * Choosing a read-aloud voice. Pure logic, no browser calls, so it can be tested.
 *
 * Privacy rule: only voices that run ON THE DEVICE are considered (`localService`). Many browsers also list network voices that
 * send the text to a company's servers; those are never chosen, so reading a report aloud never sends it anywhere.
 *
 * Honesty rule: a language is "native" only if a voice for that language exists. Nigerian Pidgin has no voice of its own, so it is read
 * with a Nigerian English voice and labelled "approximate": the words are understandable but the accent will not match.
 */
export interface VoiceLike { name: string; lang: string; localService: boolean }
export type VoiceQuality = "native" | "approximate" | "none";
export interface VoicePick<V extends VoiceLike = VoiceLike> { quality: VoiceQuality; voice: V | null; /** The language tag to speak with. */ lang: string }

export type SpeechLang = "en" | "pcm" | "ha" | "yo" | "ig";
const TAG: Record<SpeechLang, string> = { en: "en-NG", pcm: "en-NG", ha: "ha-NG", yo: "yo-NG", ig: "ig-NG" };

const base = (lang: string) => lang.toLowerCase().replace("_", "-").split("-")[0]!;
const region = (lang: string) => lang.toLowerCase().replace("_", "-").split("-")[1] ?? "";

export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: SpeechLang): VoicePick<V> {
  const local = voices.filter((v) => v.localService);
  const english = local.filter((v) => base(v.lang) === "en");
  const nigerianEnglish = english.find((v) => region(v.lang) === "ng");
  if (lang === "en") { const v = nigerianEnglish ?? english[0] ?? null; return { quality: v ? "native" : "none", voice: v, lang: v?.lang ?? TAG.en }; }
  if (lang === "pcm") { const v = nigerianEnglish ?? english[0] ?? null; return { quality: v ? "approximate" : "none", voice: v, lang: v?.lang ?? TAG.pcm }; }
  const own = local.find((v) => base(v.lang) === lang && region(v.lang) === "ng") ?? local.find((v) => base(v.lang) === lang) ?? null;
  return { quality: own ? "native" : "none", voice: own, lang: own?.lang ?? TAG[lang] };
}

/** Which of the five languages a report's declared language maps to, or null when it cannot be read aloud (unknown or "other"). */
export const speechLangOf = (code: string | null | undefined): SpeechLang | null => (code === "en" || code === "pcm" || code === "ha" || code === "yo" || code === "ig" ? code : null);
