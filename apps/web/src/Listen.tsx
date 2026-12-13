import { useCallback, useEffect, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { LANGS, useI18n, type Lang } from "./i18n";
import { clipFor, useClips } from "./audioManifest";
import { pickVoice, type SpeechLang, type VoicePick } from "./speechCore";

interface Engine { getVoices(): SpeechSynthesisVoice[]; speak(u: SpeechSynthesisUtterance): void; cancel(): void; addEventListener?: (t: string, l: () => void) => void; removeEventListener?: (t: string, l: () => void) => void }
const engine = (): Engine | null => (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined" ? (window.speechSynthesis as unknown as Engine) : null);

/** The voices on this device. Browsers load them late, so this listens for the change. */
export function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => engine()?.getVoices() ?? []);
  useEffect(() => {
    const e = engine();
    if (!e) return;
    const update = () => setVoices(e.getVoices());
    update();
    e.addEventListener?.("voiceschanged", update);
    return () => e.removeEventListener?.("voiceschanged", update);
  }, []);
  return voices;
}

export const usePick = (lang: SpeechLang): VoicePick<SpeechSynthesisVoice> => pickVoice(useVoices(), lang);

/**
 * "Listen" for a piece of text. Shown only when this device has a suitable voice, so a button that cannot work never appears; the Help
 * page lists what each language has. An approximate voice (Pidgin read with a Nigerian English voice) is labelled as such.
 * The text is spoken by the device itself and never sent anywhere.
 */
export function ListenButton({ text, lang, className = "" }: { text: string; lang?: SpeechLang; className?: string }) {
  const { t, lang: ui } = useI18n();
  const target = lang ?? (ui as SpeechLang);
  const pick = usePick(target);
  const clips = useClips();
  const clip = clipFor(clips, target, text);
  const [speaking, setSpeaking] = useState(false);
  const alive = useRef(true);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stopClip = () => { try { audio.current?.pause(); } catch { /* ignore */ } audio.current = null; };
  useEffect(() => { alive.current = true; return () => { alive.current = false; engine()?.cancel(); stopClip(); }; }, []);
  useEffect(() => { engine()?.cancel(); stopClip(); setSpeaking(false); }, [text, target]);
  const toggle = useCallback(() => {
    const e = engine();
    if (speaking) { e?.cancel(); stopClip(); setSpeaking(false); return; }
    if (clip) { // a pre-recorded, human-approved clip of this exact fixed sentence
      try {
        const a = new Audio(clip);
        audio.current = a;
        a.onended = a.onerror = () => { if (alive.current) setSpeaking(false); };
        setSpeaking(true);
        void a.play().catch(() => { if (alive.current) setSpeaking(false); });
        return;
      } catch { setSpeaking(false); }
    }
    if (!e || !pick.voice) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = pick.voice; u.lang = pick.lang;
      u.onend = u.onerror = () => { if (alive.current) setSpeaking(false); };
      setSpeaking(true);
      e.speak(u);
    } catch { setSpeaking(false); } // a speech engine that refuses is simply silent; it must never break the screen
  }, [pick, speaking, text, clip]);
  if ((pick.quality === "none" && !clip) || !text.trim()) return null;
  return (
    <button type="button" className={`listen ${className}`} aria-pressed={speaking} onClick={toggle} lang={ui}>
      {speaking ? <Square size={14} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
      {speaking ? t("listen.stop") : !clip && pick.quality === "approximate" ? t("listen.approx") : t("listen.btn")}
    </button>
  );
}

/** What each of the five languages can do on this device: shown on the Help page so nobody has to guess why a Listen button is missing. */
export function VoiceTable() {
  const { t } = useI18n();
  const voices = useVoices();
  return (
    <div className="scroll" role="region" aria-label={t("listen.voices.title")} tabIndex={0}>
      <table>
        <thead><tr><th scope="col">{t("listen.voices.col.language")}</th><th scope="col">{t("listen.voices.col.status")}</th><th scope="col">{t("listen.voices.col.name")}</th></tr></thead>
        <tbody>
          {LANGS.map((l) => {
            const p = pickVoice(voices, l.code as Lang as SpeechLang);
            return <tr key={l.code}><th scope="row">{l.name}</th><td>{t(`listen.status.${p.quality === "approximate" ? "approx" : p.quality}`)}</td><td>{p.voice?.name ?? "—"}</td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}
