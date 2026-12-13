import { describe, expect, it } from "vitest";
import { redactPersonalData } from "@evidencegap/domain";
import { OpenAiProvider, type UsageEvent } from "../../apps/functions/src/providers/openai";
import { selectProvider } from "../../apps/functions/src/providers/extract";

const reply = (content: unknown, usage = { prompt_tokens: 120, completion_tokens: 30 }) =>
  async (_u: unknown, init?: RequestInit) => { reply.bodies.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage }), { status: 200 }); };
reply.bodies = [] as Array<{ model: string; messages: Array<{ content: string }> }>;

describe("redaction before text leaves the server (H4)", () => {
  it("replaces phone numbers and emails with placeholders and restores them, but does not pretend to remove names", () => {
    const t = "Call 08031234567 or +234 803 765 4321 or write to ada.obi@example.org. Chief Musa was there.";
    const r = redactPersonalData(t);
    expect(r.text).not.toMatch(/0803|765 4321|ada\.obi/);
    expect(r.text).toContain("[PHONE_1]");
    expect(r.text).toContain("[EMAIL_1]");
    expect(r.text).toContain("Chief Musa"); // names stay: they cannot be found reliably
    expect(r.redacted).toBe(3);
    expect(r.restore(r.text)).toBe(t);
    expect(redactPersonalData("No contact details here.").redacted).toBe(0);
  });
  it("the live provider never sends a phone number or email in any task, and the restored quote still resolves to the source", async () => {
    reply.bodies = [];
    const text = "At fictional polling unit PU-001, an observer (08031234567, a@b.org) saw voting open.";
    const quote = "At fictional polling unit PU-001, an observer (08031234567, a@b.org) saw voting open.";
    const p = new OpenAiProvider({ apiKey: "k", model: "m", fetchImpl: reply({ claims: [{ quote: quote.replace("08031234567", "[PHONE_1]").replace("a@b.org", "[EMAIL_1]"), locationCode: "PU-001", eventType: "opening", eventTime: null }] }) as unknown as typeof fetch });
    const out = (await p.extractClaims({ revisionText: text })) as { claims: Array<{ quote: string; span: { start: number; end: number } }> };
    expect(out.claims[0]!.quote).toBe(quote); // placeholders were put back, so the span matches the original text exactly
    expect(out.claims[0]!.span).toEqual({ start: 0, end: Array.from(text).length });
    const sentExtract = JSON.stringify(reply.bodies);
    expect(sentExtract).not.toMatch(/08031234567|a@b\.org/);

    reply.bodies = [];
    const tri = new OpenAiProvider({ apiKey: "k", model: "m", fetchImpl: reply({ category: "other", severity: 1, rationale: "r" }) as unknown as typeof fetch });
    await tri.triageIncident({ text: "Call 08031234567 about the queue." });
    expect(JSON.stringify(reply.bodies)).not.toMatch(/08031234567/);

    reply.bodies = [];
    const as = new OpenAiProvider({ apiKey: "k", model: "m", fetchImpl: reply({ label: "insufficient", rationale: "r", citedExcerpts: [] }) as unknown as typeof fetch });
    await as.assessClaim({ claimText: "Phone 08031234567", scope: null, facts: null, snapshotId: "s", excerpts: [{ revisionId: "r1", start: 0, end: 5, quote: "mail x@y.com", locationCode: "PU-001", relation: "supports" }] });
    expect(JSON.stringify(reply.bodies)).not.toMatch(/08031234567|x@y\.com/);
  });
});

describe("per-task models and the usage log (H4)", () => {
  it("uses the task's own model when set, otherwise the default", async () => {
    reply.bodies = [];
    const p = new OpenAiProvider({ apiKey: "k", model: "base-model", models: { triage: "cheap-model" }, fetchImpl: reply({ category: "other", severity: 1, rationale: "r" }) as unknown as typeof fetch });
    const t = (await p.triageIncident({ text: "x" })) as { model: string };
    expect(t.model).toBe("cheap-model");
    expect(reply.bodies[0]!.model).toBe("cheap-model");
    await new OpenAiProvider({ apiKey: "k", model: "base-model", fetchImpl: reply({ category: "other", severity: 1, rationale: "r" }) as unknown as typeof fetch }).triageIncident({ text: "x" });
    expect(reply.bodies[1]!.model).toBe("base-model");
  });
  it("reports sizes and timing for every call, success or failure, and never the text, key or output", async () => {
    const events: UsageEvent[] = [];
    const secret = "TOPSECRET-REPORT-TEXT";
    const ok = new OpenAiProvider({ apiKey: "sk-test-key", model: "m", onUsage: (u) => events.push(u), fetchImpl: reply({ category: "other", severity: 1, rationale: secret }) as unknown as typeof fetch });
    await ok.triageIncident({ text: secret });
    const bad = new OpenAiProvider({ apiKey: "sk-test-key", model: "m", onUsage: (u) => events.push(u), fetchImpl: (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch });
    await bad.triageIncident({ text: secret }).catch(() => undefined);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ task: "triage", model: "m", inputTokens: 120, outputTokens: 30, ok: true });
    expect(events[1]).toMatchObject({ ok: false, inputTokens: null });
    expect(JSON.stringify(events)).not.toMatch(/TOPSECRET|sk-test-key/);
  });
  it("selectProvider reads task models from the environment and stays mock unless live", () => {
    expect(selectProvider("mock", {}).mode).toBe("mock");
    const live = selectProvider("live", { OPENAI_API_KEY: "k", OPENAI_MODEL: "a", OPENAI_MODEL_TRIAGE: "b" });
    expect(live.mode).toBe("live");
    expect(live.model).toBe("a");
  });
});
