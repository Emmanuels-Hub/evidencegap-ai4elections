import { describe, expect, it } from "vitest";
import { decodeText, MAX_UPLOAD_BYTES, sniffMime, validateUpload } from "@evidencegap/domain";

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PDF = enc("%PDF-1.7\n%...");

describe("upload validation (magic bytes)", () => {
  it("accepts text, pdf, png and jpeg when declared type matches content", () => {
    expect(validateUpload("text/plain; charset=utf-8", enc("hello 28/40"))).toEqual({ ok: true, mime: "text/plain" });
    expect(validateUpload("application/pdf", PDF)).toEqual({ ok: true, mime: "application/pdf" });
    expect(validateUpload("image/png", PNG)).toEqual({ ok: true, mime: "image/png" });
    expect(validateUpload("image/jpeg", JPG)).toEqual({ ok: true, mime: "image/jpeg" });
  });
  it("blocks spoofed types (extension/declared type lies about content)", () => {
    expect(validateUpload("text/plain", PNG)).toEqual({ ok: false, code: "type_mismatch" });
    expect(validateUpload("image/png", enc("<script>alert(1)</script>"))).toEqual({ ok: false, code: "type_mismatch" });
    expect(validateUpload("application/pdf", JPG)).toEqual({ ok: false, code: "type_mismatch" });
  });
  it("blocks disallowed types, empty and oversized bodies", () => {
    expect(validateUpload("image/gif", enc("GIF89a"))).toEqual({ ok: false, code: "type_not_allowed" });
    expect(validateUpload("text/html", enc("<p>x</p>"))).toEqual({ ok: false, code: "type_not_allowed" });
    expect(validateUpload(undefined, enc("x"))).toEqual({ ok: false, code: "type_not_allowed" });
    expect(validateUpload("text/plain", new Uint8Array(0))).toEqual({ ok: false, code: "empty" });
    expect(validateUpload("text/plain", new Uint8Array(MAX_UPLOAD_BYTES + 1).fill(97))).toEqual({ ok: false, code: "too_large" });
  });
  it("rejects invalid UTF-8 and NUL bytes as text", () => {
    expect(sniffMime(Uint8Array.from([0xc3, 0x28]))).toBeNull();
    expect(sniffMime(Uint8Array.from([0x61, 0x00, 0x62]))).toBeNull();
  });
});

describe("text decoding", () => {
  it("strips BOM and normalises newlines", () => {
    const r = decodeText(Uint8Array.from([0xef, 0xbb, 0xbf, ...enc("a\r\nb\rc")]));
    expect(r).toEqual({ ok: true, text: "a\nb\nc" });
  });
  it("rejects whitespace-only text", () => {
    expect(decodeText(enc(" \n\t "))).toEqual({ ok: false, code: "empty" });
  });
});
