import { describe, expect, it } from "vitest";
import { pickVoice, speechLangOf, type VoiceLike } from "../../apps/web/src/speechCore";

const v = (name: string, lang: string, localService = true): VoiceLike => ({ name, lang, localService });

describe("choosing a read-aloud voice (device voices only)", () => {
  it("uses a voice for the language itself when the device has one, and calls it native", () => {
    const voices = [v("En US", "en-US"), v("Hausa", "ha-NG"), v("Yoruba", "yo-NG"), v("Igbo", "ig-NG")];
    expect(pickVoice(voices, "ha")).toMatchObject({ quality: "native", voice: { name: "Hausa" }, lang: "ha-NG" });
    expect(pickVoice(voices, "yo").voice?.name).toBe("Yoruba");
    expect(pickVoice(voices, "ig").voice?.name).toBe("Igbo");
  });

  it("matches the language whatever the region or separator, and reports none when there is no such voice", () => {
    expect(pickVoice([v("Hausa Niger", "ha_NE")], "ha").voice?.name).toBe("Hausa Niger");
    expect(pickVoice([v("En US", "en-US"), v("Zulu", "zu-ZA")], "yo")).toMatchObject({ quality: "none", voice: null, lang: "yo-NG" });
    expect(pickVoice([], "ha").quality).toBe("none");
  });

  it("never picks a network voice, because that would send the text to a company's servers", () => {
    const voices = [v("Remote Hausa", "ha-NG", false), v("Remote English", "en-NG", false)];
    for (const l of ["en", "pcm", "ha", "yo", "ig"] as const) expect(pickVoice(voices, l), l).toMatchObject({ quality: "none", voice: null });
    // a local voice wins even when a remote one is listed first
    expect(pickVoice([v("Remote Hausa", "ha-NG", false), v("Local Hausa", "ha-NG", true)], "ha").voice?.name).toBe("Local Hausa");
  });

  it("reads English with a Nigerian English voice when there is one, otherwise any English voice", () => {
    expect(pickVoice([v("UK", "en-GB"), v("Nigeria", "en-NG")], "en")).toMatchObject({ quality: "native", voice: { name: "Nigeria" } });
    expect(pickVoice([v("UK", "en-GB")], "en").voice?.name).toBe("UK");
  });

  it("reads Pidgin with a Nigerian English voice but says it is only approximate; a voice of the wrong language is never used", () => {
    expect(pickVoice([v("UK", "en-GB"), v("Nigeria", "en-NG")], "pcm")).toMatchObject({ quality: "approximate", voice: { name: "Nigeria" } });
    expect(pickVoice([v("UK", "en-GB")], "pcm").quality).toBe("approximate");
    expect(pickVoice([v("Hausa", "ha-NG")], "pcm").quality).toBe("none");
    expect(pickVoice([v("French", "fr-FR")], "ha").quality).toBe("none");
  });

  it("only the five supported report languages can be read aloud", () => {
    for (const c of ["en", "pcm", "ha", "yo", "ig"]) expect(speechLangOf(c)).toBe(c);
    for (const c of ["other", "fr", "", null, undefined]) expect(speechLangOf(c as string | null | undefined)).toBeNull();
  });
});
