/** Offsets are Unicode code-point indices, start inclusive, end exclusive (docs/DATA_MODEL.md). */
export interface Span { start: number; end: number }

export function codePointLength(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

export function isValidSpan(text: string, span: Span): boolean {
  return Number.isInteger(span.start) && Number.isInteger(span.end) &&
    span.start >= 0 && span.end > span.start && span.end <= codePointLength(text);
}

/** Returns the exact quoted text for a span, or null when the span is invalid (fail closed). */
export function sliceByCodePoints(text: string, span: Span): string | null {
  if (!isValidSpan(text, span)) return null;
  return Array.from(text).slice(span.start, span.end).join("");
}

/** Citation check: the span must resolve to exactly the quoted text. */
export function spanMatchesQuote(text: string, span: Span, quote: string): boolean {
  return sliceByCodePoints(text, span) === quote;
}
