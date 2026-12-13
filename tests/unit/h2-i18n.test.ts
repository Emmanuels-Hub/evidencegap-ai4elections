import { describe, expect, it } from "vitest";
import { DICTS, LANGS, REVIEW_STATUS, coverageOf, isTranslated, translate } from "../../apps/web/src/i18n/core";
import { en } from "../../apps/web/src/i18n/en";
import { GLOSSARY } from "../../apps/web/src/glossary";
import { OpenAiProvider, normaliseEventType } from "../../apps/functions/src/providers/openai";
import { postEvidence, getEvidence } from "../../apps/functions/src/http/evidenceHandlers";
import { makeWorld, providerWith } from "../helpers/memory";
import { MockProvider } from "../../apps/functions/src/providers/mock";
import { bearer, body, drain, json, key } from "../helpers/flow";

const tokens = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort().join(",");
const others = LANGS.filter((l) => l.code !== "en");

describe("interface translations (H2)", () => {
  it("every language has the same placeholders as the English text and no empty strings", () => {
    for (const l of others) {
      for (const [k, v] of Object.entries(DICTS[l.code])) {
        expect(v, `${l.code}:${k} is empty`).toBeTruthy();
        const source = (en as Record<string, string>)[k];
        if (source !== undefined) expect(tokens(v as string), `${l.code}:${k} placeholders`).toBe(tokens(source));
        else expect(k.startsWith("g."), `${l.code}:${k} is not an English key or a glossary key`).toBe(true);
      }
    }
  });
  it("covers every interface string and every glossary term and explanation in every language", () => {
    for (const l of others) {
      const c = coverageOf(l.code);
      expect(c.done, `${l.code} interface strings`).toBe(c.total);
      for (const k of Object.keys(GLOSSARY)) {
        expect(DICTS[l.code][`g.${k}.term` as never], `${l.code} g.${k}.term`).toBeTruthy();
        expect(DICTS[l.code][`g.${k}.short` as never], `${l.code} g.${k}.short`).toBeTruthy();
      }
    }
  });
  it("no language is marked reviewed without a reviewer name and date, and today none is", () => {
    for (const l of LANGS) {
      const s = REVIEW_STATUS[l.code];
      if (s.status === "reviewed") { expect(s.reviewedBy).toBeTruthy(); expect(s.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/); }
    }
    expect(others.map((l) => REVIEW_STATUS[l.code].status)).toEqual(["draft", "draft", "draft", "draft"]);
  });
  it("Hausa, Yorùbá and Igbo strings are not copies of the English (Pidgin is English-based, so it legitimately shares some words)", () => {
    for (const l of others.filter((x) => x.code !== "pcm")) {
      const same = Object.entries(DICTS[l.code]).filter(([k, v]) => (en as Record<string, string>)[k] === v && !/^nav\.(help)$|^signin\.email$|^lang\.|^list\.col\.id$/.test(k));
      expect(same.map(([k]) => k), `${l.code} copies English`).toEqual([]);
    }
  });
  it("falls back to English for a missing key and fills placeholders", () => {
    expect(translate("ha", "no.such.key")).toBe("no.such.key");
    expect(translate("en", "triage.waiting", { count: 3 })).toBe("Waiting for a person (3)");
    expect(translate("yo", "triage.waiting", { count: 3 })).toContain("3");
    expect(isTranslated("pcm", "nav.overview")).toBe(true);
  });
});

describe("report language (H2)", () => {
  it("is accepted from the allowed list, stored, shown on the evidence, and passed to the provider as a hint; unknown values are refused", async () => {
    const w = makeWorld();
    const seen: Array<string | undefined> = [];
    w.deps.evidence.provider = providerWith({ extractClaims: async (i) => { seen.push(i.language); return new MockProvider().extractClaims(i); }, triageIncident: async (i) => { seen.push(i.language); return new MockProvider().triageIncident(i); } });
    const send = (lang: unknown) => postEvidence(w.deps, bearer("obs1"), "o1", "p1", { contentType: "application/json", idempotencyKey: key("sub"), rawBody: json({ text: "An buɗe PU-012 da safe.", pseudonym: "obs", originKind: "observer_report", reportLanguage: lang }), headers: {} });
    expect((await send("klingon")).status).toBe(400);
    const r = await send("ha");
    expect(r.status).toBeLessThan(300);
    await drain(w);
    expect(seen.filter((x) => x === "ha").length).toBeGreaterThanOrEqual(2); // extraction and triage both got the hint
    const id = body<{ evidenceId: string }>(r).evidenceId;
    expect(body<{ reportLanguage: string }>(await getEvidence(w.deps, bearer("obs1"), "o1", "p1", id)).reportLanguage).toBe("ha");
  });
  it("the live provider adds a language note, never translates, and tidies event types", async () => {
    let sent = "";
    const fetchImpl = (async (_u: unknown, init?: RequestInit) => {
      sent = String(init?.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ claims: [{ quote: "An buɗe PU-012 da safe.", locationCode: "PU-012", eventType: "Opening Hours!", eventTime: null }] }) } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new OpenAiProvider({ apiKey: "k", model: "m", fetchImpl });
    const out = (await p.extractClaims({ revisionText: "An buɗe PU-012 da safe.", language: "ha" })) as { claims: Array<{ structured: { eventType: string | null } }> };
    expect(sent).toContain("Hausa");
    expect(sent).toContain("do not translate");
    expect(out.claims[0]!.structured.eventType).toBe("opening_hours");
    await p.extractClaims({ revisionText: "x PU-012", language: "en" }).catch(() => undefined);
    expect(sent).not.toContain("do not translate");
  });
  it("normalises event types and never invents one", () => {
    expect(normaliseEventType("equipment failure")).toBe("equipment_failure");
    expect(normaliseEventType("  Closing ")).toBe("closing");
    expect(normaliseEventType("")).toBeNull();
    expect(normaliseEventType("123")).toBeNull();
    expect(normaliseEventType(null)).toBeNull();
    expect(normaliseEventType("a".repeat(60))!.length).toBeLessThanOrEqual(32);
  });
});
