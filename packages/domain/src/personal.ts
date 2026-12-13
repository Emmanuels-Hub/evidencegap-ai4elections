/**
 * Deterministic personal-data and small-number safeguards (hackathon red lines: no unverified accusations naming individuals,
 * no collection of reporter identity, no area figures small enough to identify someone). These are conservative heuristics:
 * they WARN a person, they never prove absence. A missed name is possible; a flagged one may be innocent.
 */
export interface PersonalDataFlags { names: boolean; phones: boolean; emails: boolean }

const TITLE = "Mr|Mrs|Ms|Miss|Dr|Prof|Chief|Alhaji|Alhaja|Hajia|Pastor|Imam|Hon|Sen|Engr|Barr|Rev|Mallam|Madam|Oga|Elder|Capt|Col|Gen";
const NAMED = new RegExp(`\\b(?:${TITLE})\\.?\\s+[A-Z][a-zA-Z'-]{2,}`);
const INTRO = /\b(?:named|called|name is|known as)\s+[A-Z][a-zA-Z'-]{2,}/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
// Nigerian mobile numbers: 0 or +234 or 234, then 7/8/9 and 0/1, then 8 more digits; separators ignored.
const PHONE = /(?:\+?234|\b0)[\s.-]?[789][01](?:[\s.-]?\d){8}\b/;

export function detectPersonalData(text: string): PersonalDataFlags {
  return { names: NAMED.test(text) || INTRO.test(text), phones: PHONE.test(text), emails: EMAIL.test(text) };
}
export const hasPersonalData = (f: PersonalDataFlags): boolean => f.names || f.phones || f.emails;

/**
 * Replaces phone numbers and email addresses with placeholders ([PHONE_1], [EMAIL_1]) before text is sent to an outside AI
 * service, and gives back a function that puts the originals back into the model's reply. Names are NOT removed: they cannot be
 * found reliably, so a report that names someone still reaches the provider. Redaction lowers exposure; it is not anonymisation.
 */
export function redactPersonalData(text: string): { text: string; restore: (s: string) => string; redacted: number } {
  const map = new Map<string, string>();
  let phones = 0, emails = 0;
  const out = text
    .replace(new RegExp(EMAIL.source, "g"), (m) => { const k = `[EMAIL_${++emails}]`; map.set(k, m); return k; })
    .replace(new RegExp(PHONE.source, "g"), (m) => { const k = `[PHONE_${++phones}]`; map.set(k, m); return k; });
  return { text: out, redacted: map.size, restore: (s) => s.replace(/\[(?:PHONE|EMAIL)_\d+\]/g, (k) => map.get(k) ?? k) };
}

/**
 * Small-number suppression for any area-level or category-level count shown to people. A count below `k` is replaced by null.
 * If exactly one cell in a row is suppressed, the smallest other cell is suppressed too, so the row total cannot be used to
 * recover it. Returns new rows; inputs are not changed.
 */
export function suppressSmallCounts(rows: Array<Record<string, number>>, k: number): Array<Record<string, number | null>> {
  return rows.map((row) => {
    const keys = Object.keys(row);
    const out: Record<string, number | null> = {};
    for (const key of keys) out[key] = row[key]! > 0 && row[key]! < k ? null : row[key]!; // zero reveals nothing, so it stays visible
    const hidden = keys.filter((key) => out[key] === null && row[key]! > 0);
    if (hidden.length === 1) {
      const rest = keys.filter((key) => out[key] !== null && row[key]! > 0).sort((a, b) => row[a]! - row[b]!); // a zero cell would protect nothing
      if (rest[0] !== undefined) out[rest[0]] = null;
    }
    return out;
  });
}
