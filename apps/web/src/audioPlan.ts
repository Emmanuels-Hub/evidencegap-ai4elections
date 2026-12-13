/**
 * Recorded audio for FIXED interface sentences, made once at build time with Azure AI Speech. No runtime call to any service is ever made
 * and report text is never voiced this way (a report's text would not be in the approved list and cannot match a recorded clip).
 *
 * Three gates stand between a sentence and a recording:
 *   1. A named person has approved THAT EXACT TEXT in that language (the approval stores a fingerprint of the text, so editing the
 *      sentence cancels the approval until it is approved again). AI-drafted translations are not approved by default.
 *   2. The language has an Azure voice. Per Microsoft's language-support page (checked 2026-12-01) the only Nigerian text-to-speech voices
 *      are English (Nigeria): en-NG-EzinneNeural and en-NG-AbeoNeural. Hausa, Yoruba and Igbo are listed for speech RECOGNITION only.
 *      Pidgin is voiced with the Nigerian English voice and stays labelled approximate in the interface.
 *   3. The key is only ever sent to https://<region>.tts.speech.microsoft.com.
 */
export type AudioLang = "en" | "pcm" | "ha" | "yo" | "ig";

export const AZURE_VOICE_FOR: Record<AudioLang, string | null> = { en: "en-NG-EzinneNeural", pcm: "en-NG-EzinneNeural", ha: null, yo: null, ig: null };
export const MAX_CLIP_CHARS = 600;

/** A short fingerprint used to find a recorded clip for an exact sentence. It is a lookup key, not security. */
export function textKey(text: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
    b ^= b >>> 13;
  }
  return a.toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

export interface Approval { lang: AudioLang; key: string; textKey: string; reviewedBy: string; reviewedOn: string }
export interface PlannedClip { lang: AudioLang; key: string; text: string; id: string; voice: string }
export interface Refusal { lang: string; key: string; reason: string }
export interface AudioPlan { clips: PlannedClip[]; refused: Refusal[]; characters: number }

/** Decides what may be recorded. Nothing is sent anywhere here. */
export function planAudio(approvals: readonly Approval[], textOf: (lang: AudioLang, key: string) => string | null): AudioPlan {
  const clips: PlannedClip[] = [], refused: Refusal[] = [];
  const seen = new Set<string>();
  for (const a of approvals) {
    const why = (reason: string) => refused.push({ lang: String(a.lang), key: String(a.key), reason });
    if (!a.reviewedBy || !String(a.reviewedBy).trim() || !/^\d{4}-\d{2}-\d{2}$/.test(String(a.reviewedOn ?? ""))) { why("approval needs a reviewer name and a date (YYYY-MM-DD)"); continue; }
    const voice = AZURE_VOICE_FOR[a.lang];
    if (voice === undefined) { why("unknown language"); continue; }
    if (voice === null) { why("Azure has no text-to-speech voice for this language (only English (Nigeria)); use another service or the device voice"); continue; }
    const text = textOf(a.lang, a.key);
    if (!text || !text.trim()) { why("no such sentence in that language"); continue; }
    if (textKey(text) !== a.textKey) { why("the sentence changed since it was approved; approve the new wording first"); continue; }
    if (text.length > MAX_CLIP_CHARS) { why(`longer than ${MAX_CLIP_CHARS} characters`); continue; }
    const id = `${a.lang}-${textKey(text)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    clips.push({ lang: a.lang, key: a.key, text, id, voice });
  }
  return { clips, refused, characters: clips.reduce((n, c) => n + c.text.length, 0) };
}

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
export const ssml = (text: string, voice: string) => `<speak version="1.0" xml:lang="en-NG" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${voice}">${escapeXml(text)}</voice></speak>`;

/** The only address a speech key may be sent to. Returns null for anything that is not a plain region name. */
export const speechUrl = (region: string): string | null => (/^[a-z0-9]{3,30}$/.test(region) ? `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1` : null);

export interface Manifest { version: 1; generatedAt: string; entries: Record<string, { file: string; voice: string }> }

/** Records the planned clips. `write` stores a file; the key never appears in an error. */
export async function recordClips(plan: AudioPlan, opts: { key: string; region: string; fetchImpl?: typeof fetch; now?: () => Date }, write: (path: string, bytes: Uint8Array) => Promise<void>): Promise<Manifest> {
  const url = speechUrl(opts.region);
  if (!url) throw new Error("AZURE_SPEECH_REGION must be a plain region name such as southafricanorth");
  if (!opts.key) throw new Error("AZURE_SPEECH_KEY is not set");
  const entries: Manifest["entries"] = {};
  for (const c of plan.clips) {
    const res = await (opts.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": opts.key, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "evidencegap-audio-build" },
      body: ssml(c.text, c.voice),
    });
    if (!res.ok) throw new Error(`Azure Speech refused ${c.lang}:${c.key} with status ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length < 100) throw new Error(`Azure Speech returned almost no audio for ${c.lang}:${c.key}`);
    const file = `audio/${c.lang}/${c.id}.mp3`;
    await write(file, bytes);
    entries[`${c.lang}:${textKey(c.text)}`] = { file, voice: c.voice };
  }
  return { version: 1, generatedAt: (opts.now ?? (() => new Date()))().toISOString(), entries };
}
