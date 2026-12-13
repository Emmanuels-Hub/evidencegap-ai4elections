export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header);
  return m?.[1] ?? null;
}

export type TokenVerifier = (token: string) => Promise<{ uid: string }>;

/** Production must never trust emulators or bypass flags. */
export function assertSafeRuntime(env: Record<string, string | undefined>): void {
  const emulated = env["FUNCTIONS_EMULATOR"] === "true";
  if (!emulated && (env["FIREBASE_AUTH_EMULATOR_HOST"] || env["FIRESTORE_EMULATOR_HOST"] || env["AUTH_BYPASS"])) {
    throw new Error("emulator or bypass settings are not allowed outside the emulator");
  }
}
