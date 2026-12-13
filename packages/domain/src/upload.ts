import { createHash } from "node:crypto";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_TEXT_CHARS = 200_000;
export const ALLOWED_MIMES = ["text/plain", "application/pdf", "image/png", "image/jpeg"] as const;
export type AllowedMime = (typeof ALLOWED_MIMES)[number];

export type UploadCheck =
  | { ok: true; mime: AllowedMime }
  | { ok: false; code: "empty" | "too_large" | "type_not_allowed" | "type_mismatch" };

export const sha256Hex = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

const startsWith = (b: Uint8Array, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);

/** Content sniffing by magic bytes. Text is accepted only if it is strict UTF-8 without NUL bytes. */
export function sniffMime(bytes: Uint8Array): AllowedMime | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  return decodeText(bytes).ok ? "text/plain" : null;
}

/** The declared Content-Type must be allowed AND match the sniffed content (spoofed extensions are blocked). */
export function validateUpload(declaredType: string | undefined, bytes: Uint8Array): UploadCheck {
  if (bytes.length === 0) return { ok: false, code: "empty" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, code: "too_large" };
  const declared = (declaredType ?? "").split(";")[0]!.trim().toLowerCase();
  if (!(ALLOWED_MIMES as readonly string[]).includes(declared)) return { ok: false, code: "type_not_allowed" };
  if (declared === "text/plain") {
    const d = decodeText(bytes);
    if (!d.ok && d.code === "empty") return { ok: false, code: "empty" };
    if (!d.ok && d.code === "text_too_long") return { ok: false, code: "too_large" };
  }
  const sniffed = sniffMime(bytes);
  if (sniffed !== declared) return { ok: false, code: "type_mismatch" };
  return { ok: true, mime: sniffed };
}

export type TextDecode = { ok: true; text: string } | { ok: false; code: "invalid_utf8" | "contains_nul" | "text_too_long" | "empty" };

/**
 * Strict UTF-8 decode, BOM stripped, CRLF/CR normalised to LF. The result is the canonical stored text that
 * span offsets (Unicode code points) refer to.
 */
export function decodeText(bytes: Uint8Array): TextDecode {
  let s: string;
  try { s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes); } catch { return { ok: false, code: "invalid_utf8" }; }
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  if (s.includes("\u0000")) return { ok: false, code: "contains_nul" };
  s = s.replace(/\r\n?/g, "\n");
  if (s.trim().length === 0) return { ok: false, code: "empty" };
  if (Array.from(s).length > MAX_TEXT_CHARS) return { ok: false, code: "text_too_long" };
  return { ok: true, text: s };
}
