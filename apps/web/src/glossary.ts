/**
 * Plain-language meanings for the words this app uses. One idea per entry, short sentences, an example where it helps.
 * The same words are used on every screen. These are DRAFT wording until a non-engineer has read them (H3 review) and until
 * they are translated and reviewed by native speakers (H2).
 */
export interface GlossaryEntry { term: string; short: string; example?: string }

export const GLOSSARY: Record<string, GlossaryEntry> = {
  coverage: { term: "Coverage", short: "How many of the reports we expected have actually arrived.", example: "28 of 40 means reports came in for 28 of the 40 places and times we planned for." },
  denominator: { term: "Denominator", short: "The full list we expected to hear from. Coverage is always counted against this list, so the number means something.", example: "40 expected polling units." },
  unknown: { term: "Unknown", short: "No report arrived, so we do not know what happened. A missing report is not proof that something went wrong." },
  evidence: { term: "Evidence", short: "A report someone sent in: text, a photo or a document. We keep the original exactly as it arrived." },
  claim: { term: "Claim", short: "One statement picked out of a report, such as where something happened and when. A claim is a suggestion until a person confirms it.", example: "\"Voting opened at 08:30 at unit PU-001.\"" },
  confirmed: { term: "Confirmed", short: "A person checked the claim against the report and agreed it was read correctly. It does not mean the report is true." },
  assessment: { term: "Check against evidence", short: "We take a statement someone wants to make and see how far the reports you have actually support it." },
  supported: { term: "Supported", short: "The reports you submitted back up the statement. It does not prove the statement is true everywhere." },
  insufficient: { term: "Not enough evidence", short: "The reports do not cover enough to say yes or no." },
  snapshot: { term: "Frozen snapshot", short: "A saved copy of the confirmed evidence at one moment, so a result can always be explained later." },
  stale: { term: "Out of date", short: "New evidence has arrived since this result was made. Run the check again." },
  triage: { term: "Triage", short: "Sorting reports by what kind of problem they describe and how serious it seems, so people can look at the important ones first." },
  severity: { term: "Severity", short: "How serious a report seems, from 0 (no concern) to 4 (urgent). The AI's guess can be wrong, so a person decides.", example: "A threat to voters would be 4. Good practice seen would be 0." },
  ai_suggestion: { term: "AI suggestion", short: "A guess made by a computer program. It never decides anything. A person always has the last word." },
  pseudonym: { term: "Pseudonym", short: "A made-up label instead of a real name, so the person who reported stays private.", example: "observer-7" },
  revision: { term: "Revision", short: "A saved version of a text. When something is corrected we keep the old version too." },
  mock: { term: "Mock mode", short: "The program is using simple fixed rules instead of a real AI. It is for practice and testing." },
  synthetic: { term: "Synthetic data", short: "Made-up example data. Nothing in it is about real people or real elections." },
};
