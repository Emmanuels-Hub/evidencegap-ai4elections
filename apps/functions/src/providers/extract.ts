import { ExtractClaimsOutputSchema, type ExtractClaimsOutput, type ProviderMode } from "@evidencegap/contracts";
import { spanMatchesQuote } from "@evidencegap/domain";
import { OpenAiProvider, type OpenAiConfig } from "./openai.js";
import { MockProvider } from "./mock.js";
import { InvalidProviderOutputError, type AiProvider } from "./types.js";

export function selectProvider(mode: ProviderMode, env: Record<string, string | undefined> = process.env): AiProvider {
  // Live = a hosted model reached through one adapter: Azure OpenAI when AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_DEPLOYMENT and
  // AZURE_OPENAI_API_KEY are all set, otherwise OpenAI. Keys come from the server environment only; anything missing fails closed per call.
  const azure: Pick<OpenAiConfig, "azure"> = env["AZURE_OPENAI_ENDPOINT"] && env["AZURE_OPENAI_DEPLOYMENT"]
    ? { azure: { endpoint: env["AZURE_OPENAI_ENDPOINT"], deployment: env["AZURE_OPENAI_DEPLOYMENT"], apiVersion: env["AZURE_OPENAI_API_VERSION"] ?? "2024-10-21" } } : {};
  const viaAzure = "azure" in azure;
  return mode === "live"
    ? new OpenAiProvider({
      ...azure,
      apiKey: viaAzure ? env["AZURE_OPENAI_API_KEY"] : env["OPENAI_API_KEY"], model: viaAzure ? env["AZURE_OPENAI_DEPLOYMENT"] : env["OPENAI_MODEL"],
      models: { extract: env["OPENAI_MODEL_EXTRACT"], split: env["OPENAI_MODEL_SPLIT"], assess: env["OPENAI_MODEL_ASSESS"], triage: env["OPENAI_MODEL_TRIAGE"] },
      onUsage: (u) => console.log(JSON.stringify({ event: "ai_usage", ...u })), // sizes and timing only; never text, keys or output
    })
    : new MockProvider();
}

/**
 * Validates provider output against the schema and checks every citation resolves to the exact quoted text
 * in the submitted revision. Anything else throws (fail closed); no partial results are returned.
 */
export async function extractClaimsChecked(provider: AiProvider, revisionText: string, language?: string): Promise<ExtractClaimsOutput> {
  const raw = await provider.extractClaims({ revisionText, language });
  const parsed = ExtractClaimsOutputSchema.safeParse(raw);
  if (!parsed.success) throw new InvalidProviderOutputError("provider output failed schema validation");
  if (parsed.data.providerMode !== provider.mode) throw new InvalidProviderOutputError("provider mode label mismatch");
  for (const c of parsed.data.claims) {
    if (!spanMatchesQuote(revisionText, c.span, c.quote)) throw new InvalidProviderOutputError("citation does not match source text");
  }
  return parsed.data;
}
