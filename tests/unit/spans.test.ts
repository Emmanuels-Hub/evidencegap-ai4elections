import { describe, expect, it } from "vitest";
import { sliceByCodePoints, spanMatchesQuote, isValidSpan, codePointLength } from "@evidencegap/domain";

describe("spans (code-point offsets)", () => {
  const text = "Ballot 😀 count: 28/40";
  it("counts non-BMP characters as one", () => {
    expect(codePointLength("😀")).toBe(1);
    expect("😀".length).toBe(2);
  });
  it("slices by code point, not UTF-16 index", () => {
    expect(sliceByCodePoints(text, { start: 7, end: 8 })).toBe("😀");
    expect(sliceByCodePoints(text, { start: 9, end: 14 })).toBe("count");
  });
  it("fails closed on invalid spans", () => {
    expect(sliceByCodePoints(text, { start: -1, end: 3 })).toBeNull();
    expect(sliceByCodePoints(text, { start: 5, end: 5 })).toBeNull();
    expect(sliceByCodePoints(text, { start: 0, end: 999 })).toBeNull();
    expect(isValidSpan(text, { start: 1.5, end: 3 })).toBe(false);
  });
  it("citation must match quoted text exactly", () => {
    expect(spanMatchesQuote(text, { start: 9, end: 14 }, "count")).toBe(true);
    expect(spanMatchesQuote(text, { start: 9, end: 14 }, "Count")).toBe(false);
  });
});
