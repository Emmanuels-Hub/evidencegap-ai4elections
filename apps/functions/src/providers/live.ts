import { ProviderNotConfiguredError, type AiProvider } from "./types.js";

/**
 * Placeholder for the real provider. No credentials or approved processing policy exist yet (STATUS.md blocker), so
 * every call fails closed rather than silently falling back to mock output. Keys will come from function secrets only.
 */
export class LiveProvider implements AiProvider {
  readonly mode = "live" as const;
  readonly model = "unconfigured";
  async extractClaims(): Promise<unknown> { throw new ProviderNotConfiguredError(); }
  async splitConclusion(): Promise<unknown> { throw new ProviderNotConfiguredError(); }
  async assessClaim(): Promise<unknown> { throw new ProviderNotConfiguredError(); }
  async triageIncident(): Promise<unknown> { throw new ProviderNotConfiguredError(); }
}
