import { describe, expect, it } from "vitest";
import { OpenAiProvider, azureUrl } from "../../apps/functions/src/providers/openai";
import { selectProvider } from "../../apps/functions/src/providers/extract";
import { ProviderNotConfiguredError } from "../../apps/functions/src/providers/types";

const seen: Array<{ url: string; headers: Record<string, string>; body: { model?: string } }> = [];
const fake = (async (url: unknown, init?: RequestInit) => {
  seen.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ category: "other", severity: 1, rationale: "r" }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });
}) as unknown as typeof fetch;

describe("Azure OpenAI behind the same provider interface (R6; not tested against a real Azure resource)", () => {
  it("builds the deployment address only for an https Azure OpenAI host with sane names", () => {
    expect(azureUrl({ endpoint: "https://my-res.openai.azure.com", deployment: "gpt-mini", apiVersion: "2024-10-21" })).toBe("https://my-res.openai.azure.com/openai/deployments/gpt-mini/chat/completions?api-version=2024-10-21");
    expect(azureUrl({ endpoint: "https://my-res.cognitiveservices.azure.com/", deployment: "d1", apiVersion: "2025-01-01-preview" })).toContain("/openai/deployments/d1/");
    for (const bad of ["http://my-res.openai.azure.com", "https://evil.example.com", "https://openai.azure.com.evil.com", "https://my-res.openai.azure.com.attacker.io", "not a url", "https://localhost:9999"]) {
      expect(azureUrl({ endpoint: bad, deployment: "d", apiVersion: "2024-10-21" }), bad).toBeNull();
    }
    expect(azureUrl({ endpoint: "https://r.openai.azure.com", deployment: "../x", apiVersion: "2024-10-21" })).toBeNull();
    expect(azureUrl({ endpoint: "https://r.openai.azure.com", deployment: "d", apiVersion: "latest" })).toBeNull();
  });

  it("sends the key as api-key (not as a bearer token) to the Azure address, and nothing to api.openai.com", async () => {
    seen.length = 0;
    const p = new OpenAiProvider({ apiKey: "azure-secret", model: "gpt-mini", azure: { endpoint: "https://r.openai.azure.com", deployment: "gpt-mini", apiVersion: "2024-10-21" }, fetchImpl: fake });
    const out = (await p.triageIncident({ text: "Card reader not working." })) as { model: string };
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://r.openai.azure.com/openai/deployments/gpt-mini/chat/completions?api-version=2024-10-21");
    expect(seen[0]!.headers["api-key"]).toBe("azure-secret");
    expect(seen[0]!.headers["Authorization"]).toBeUndefined();
    expect(JSON.stringify(seen)).not.toContain("api.openai.com");
    expect(out.model).toBe("gpt-mini"); // the output names the deployment
  });

  it("refuses to send anything when the Azure endpoint is not a real Azure host (the key never leaves)", async () => {
    seen.length = 0;
    const p = new OpenAiProvider({ apiKey: "azure-secret", model: "d", azure: { endpoint: "https://evil.example.com", deployment: "d", apiVersion: "2024-10-21" }, fetchImpl: fake });
    await expect(p.triageIncident({ text: "x" })).rejects.toThrow(ProviderNotConfiguredError);
    expect(seen).toHaveLength(0);
  });

  it("selectProvider uses Azure only when endpoint, deployment and key are all configured, and plain OpenAI otherwise", async () => {
    seen.length = 0;
    expect(selectProvider("mock", { AZURE_OPENAI_ENDPOINT: "https://r.openai.azure.com" }).mode).toBe("mock"); // nothing live unless asked
    const az = selectProvider("live", { AZURE_OPENAI_ENDPOINT: "https://r.openai.azure.com", AZURE_OPENAI_DEPLOYMENT: "dep", AZURE_OPENAI_API_KEY: "k" });
    expect(az.model).toBe("dep");
    const partial = selectProvider("live", { AZURE_OPENAI_ENDPOINT: "https://r.openai.azure.com", OPENAI_API_KEY: "oa", OPENAI_MODEL: "m" });
    expect(partial.model).toBe("m"); // an incomplete Azure setup falls back to OpenAI, never to a half-configured Azure call
    const none = selectProvider("live", {});
    await expect(none.triageIncident({ text: "x" })).rejects.toThrow(ProviderNotConfiguredError);
  });
});
