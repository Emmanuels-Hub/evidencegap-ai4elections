export const ratio = (num: number, den: number): number | null => (den === 0 ? null : num / den);
export const fmt = (v: number | null, digits = 3): string => (v === null ? "n/a" : v.toFixed(digits));

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx]!;
}

export interface ClassStats { label: string; support: number; predicted: number; tp: number; precision: number | null; recall: number | null; f1: number | null }

/** Per-class precision / recall / F1 and macro-F1 over the labels that actually occur (support > 0 or predicted > 0). */
export function classMetrics(labels: readonly string[], pairs: Array<{ gold: string; got: string }>): { perClass: ClassStats[]; macroF1: number | null; accuracy: number | null; matrix: Record<string, Record<string, number>> } {
  const matrix: Record<string, Record<string, number>> = {};
  for (const g of labels) { matrix[g] = {}; for (const p of labels) matrix[g]![p] = 0; }
  for (const { gold, got } of pairs) { matrix[gold] ??= {}; matrix[gold]![got] = (matrix[gold]![got] ?? 0) + 1; }
  const perClass: ClassStats[] = labels.map((label) => {
    const tp = pairs.filter((p) => p.gold === label && p.got === label).length;
    const support = pairs.filter((p) => p.gold === label).length;
    const predicted = pairs.filter((p) => p.got === label).length;
    const precision = ratio(tp, predicted), recall = ratio(tp, support);
    const f1 = precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : precision === null && recall === null ? null : 0;
    return { label, support, predicted, tp, precision, recall, f1 };
  });
  const scored = perClass.filter((c) => c.support > 0 || c.predicted > 0);
  const macroF1 = scored.length ? scored.reduce((a, c) => a + (c.f1 ?? 0), 0) / scored.length : null;
  return { perClass, macroF1, accuracy: ratio(pairs.filter((p) => p.gold === p.got).length, pairs.length), matrix };
}

export function matrixMarkdown(labels: readonly string[], matrix: Record<string, Record<string, number>>): string {
  const head = `| gold \\ system | ${labels.join(" | ")} |`;
  const sep = `|---|${labels.map(() => "---:").join("|")}|`;
  const rows = labels.map((g) => `| **${g}** | ${labels.map((p) => matrix[g]?.[p] ?? 0).join(" | ")} |`);
  return [head, sep, ...rows].join("\n");
}
