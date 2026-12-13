import { describe, expect, it } from "vitest";
import { AZURE_VOICE_FOR, MAX_CLIP_CHARS, planAudio, recordClips, speechUrl, ssml, textKey, type Approval } from "../../apps/web/src/audioPlan";

const TEXT: Record<string, string> = { "en:a": "See how many of the reports we expected have arrived.", "pcm:a": "Look how many of the reports wey we expect don land.", "ha:a": "Duba yawan rahotannin.", "yo:a": "Wo iye ìròyìn tí a retí tó dé.", "ig:a": "Lee ole n'ime akụkọ." };
const textOf = (lang: string, key: string) => TEXT[`${lang}:${key}`] ?? null;
const ok = (lang: Approval["lang"], key = "a", by = "A. Reviewer", on = "2026-12-01"): Approval => ({ lang, key, textKey: textKey(textOf(lang, key) ?? ""), reviewedBy: by, reviewedOn: on });

describe("which sentences may be recorded (Azure AI Speech, build time only)", () => {
  it("records an approved English sentence with the Nigerian English voice, and Pidgin with the same voice", () => {
    const p = planAudio([ok("en"), ok("pcm")], textOf);
    expect(p.refused).toEqual([]);
    expect(p.clips.map((c) => [c.lang, c.voice])).toEqual([["en", "en-NG-EzinneNeural"], ["pcm", "en-NG-EzinneNeural"]]);
    expect(p.characters).toBe(TEXT["en:a"]!.length + TEXT["pcm:a"]!.length);
  });

  it("refuses Hausa, Yoruba and Igbo, because Azure has no text-to-speech voice for them", () => {
    expect(AZURE_VOICE_FOR.ha).toBeNull(); expect(AZURE_VOICE_FOR.yo).toBeNull(); expect(AZURE_VOICE_FOR.ig).toBeNull();
    const p = planAudio([ok("ha"), ok("yo"), ok("ig")], textOf);
    expect(p.clips).toEqual([]);
    expect(p.refused).toHaveLength(3);
    expect(p.refused[0]!.reason).toMatch(/no text-to-speech voice/);
  });

  it("refuses an approval with no reviewer, no valid date, or for wording that changed after it was approved", () => {
    expect(planAudio([ok("en", "a", "")], textOf).refused[0]!.reason).toMatch(/reviewer name and a date/);
    expect(planAudio([ok("en", "a", "Me", "1 December")], textOf).refused[0]!.reason).toMatch(/reviewer name and a date/);
    const stale = { ...ok("en"), textKey: textKey("An earlier wording of this sentence.") };
    expect(planAudio([stale], textOf).refused[0]!.reason).toMatch(/changed since it was approved/);
    expect(planAudio([ok("en", "missing")], textOf).refused[0]!.reason).toMatch(/no such sentence/);
    expect(planAudio([{ ...ok("en"), lang: "fr" as never }], textOf).refused[0]!.reason).toMatch(/unknown language/);
  });

  it("refuses very long text and does not record the same sentence twice", () => {
    const long = "x".repeat(MAX_CLIP_CHARS + 1);
    expect(planAudio([{ lang: "en", key: "long", textKey: textKey(long), reviewedBy: "Me", reviewedOn: "2026-12-01" }], () => long).refused[0]!.reason).toMatch(/longer than/);
    expect(planAudio([ok("en"), ok("en")], textOf).clips).toHaveLength(1);
  });

  it("with no approvals nothing is planned, so a default run records nothing", () => {
    expect(planAudio([], textOf)).toEqual({ clips: [], refused: [], characters: 0 });
  });
});

describe("the request to Azure", () => {
  it("escapes the text inside the SSML and names the voice", () => {
    const x = ssml(`Tom & "Jerry" <b>'s</b>`, "en-NG-EzinneNeural");
    expect(x).toContain("Tom &amp; &quot;Jerry&quot; &lt;b&gt;&apos;s&lt;/b&gt;");
    expect(x).toContain('<voice name="en-NG-EzinneNeural">');
    expect(x).not.toContain("<b>");
  });

  it("only builds an address from a plain region name, so the key cannot be sent to another host", () => {
    expect(speechUrl("southafricanorth")).toBe("https://southafricanorth.tts.speech.microsoft.com/cognitiveservices/v1");
    for (const bad of ["evil.com/x", "a b", "UPPER", "x".repeat(40), "", "..", "a@b", "ab", "westeurope.evil.com"]) expect(speechUrl(bad), bad).toBeNull();
  });

  it("sends the key only in the key header to the speech host, writes each clip and returns a manifest keyed by language and sentence", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const fetchImpl = (async (url: unknown, init?: RequestInit) => { calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: String(init?.body) }); return new Response(new Uint8Array(500).fill(7), { status: 200 }); }) as unknown as typeof fetch;
    const files = new Map<string, number>();
    const plan = planAudio([ok("en"), ok("pcm")], textOf);
    const manifest = await recordClips(plan, { key: "secret-speech-key", region: "southafricanorth", fetchImpl, now: () => new Date("2026-12-01T10:00:00Z") }, async (path, bytes) => { files.set(path, bytes.length); });
    expect(calls).toHaveLength(2);
    for (const c of calls) {
      expect(c.url).toBe("https://southafricanorth.tts.speech.microsoft.com/cognitiveservices/v1");
      expect(c.headers["Ocp-Apim-Subscription-Key"]).toBe("secret-speech-key");
      expect(c.headers["Content-Type"]).toBe("application/ssml+xml");
      expect(c.body).not.toContain("secret-speech-key");
    }
    expect([...files.keys()]).toEqual([`audio/en/en-${textKey(TEXT["en:a"]!)}.mp3`, `audio/pcm/pcm-${textKey(TEXT["pcm:a"]!)}.mp3`]);
    expect(manifest.entries[`en:${textKey(TEXT["en:a"]!)}`]).toEqual({ file: `audio/en/en-${textKey(TEXT["en:a"]!)}.mp3`, voice: "en-NG-EzinneNeural" });
    expect(manifest.generatedAt).toBe("2026-12-01T10:00:00.000Z");
  });

  it("refuses before any request when the key or region is wrong, and never puts the key in an error", async () => {
    let called = 0;
    const fetchImpl = (async () => { called++; return new Response("nope", { status: 401 }); }) as unknown as typeof fetch;
    const plan = planAudio([ok("en")], textOf);
    await expect(recordClips(plan, { key: "", region: "southafricanorth", fetchImpl }, async () => undefined)).rejects.toThrow(/AZURE_SPEECH_KEY/);
    await expect(recordClips(plan, { key: "k", region: "evil.com/x", fetchImpl }, async () => undefined)).rejects.toThrow(/AZURE_SPEECH_REGION/);
    expect(called).toBe(0);
    const err = await recordClips(plan, { key: "secret-speech-key", region: "westeurope", fetchImpl }, async () => undefined).catch((e: Error) => e);
    expect(String(err)).toContain("401");
    expect(String(err)).not.toContain("secret-speech-key");
    const tiny = (async () => new Response(new Uint8Array(5), { status: 200 })) as unknown as typeof fetch;
    await expect(recordClips(plan, { key: "k", region: "westeurope", fetchImpl: tiny }, async () => undefined)).rejects.toThrow(/almost no audio/);
  });
});
