import { useEffect, useState } from "react";
import { textKey, type Manifest } from "./audioPlan";

/** Recorded clips exist only for approved fixed interface sentences (see audioPlan.ts). Anything not in the manifest is read by the device voice. */
let loaded: Promise<Manifest["entries"]> | null = null;

export function loadManifest(): Promise<Manifest["entries"]> {
  loaded ??= fetch("/audio/manifest.json", { cache: "no-cache" })
    .then(async (r) => {
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return {}; // 404 or the single-page fallback page
      const m = (await r.json()) as Partial<Manifest>;
      return m && m.version === 1 && m.entries && typeof m.entries === "object" ? m.entries : {};
    })
    .catch(() => ({}));
  return loaded;
}

export function clipFor(entries: Manifest["entries"], lang: string, text: string): string | null {
  const e = entries[`${lang}:${textKey(text)}`];
  return e && /^audio\/[a-z]+\/[a-z]+-[0-9a-f]{16}\.mp3$/.test(e.file) ? `/${e.file}` : null;
}

export function useClips(): Manifest["entries"] {
  const [entries, setEntries] = useState<Manifest["entries"]>({});
  useEffect(() => { let on = true; void loadManifest().then((m) => { if (on) setEntries(m); }); return () => { on = false; }; }, []);
  return entries;
}

/** For tests: forget the cached manifest. */
export const resetManifest = () => { loaded = null; };
