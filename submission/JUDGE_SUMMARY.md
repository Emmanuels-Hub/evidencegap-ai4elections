# EvidenceGap in one page (for judges)

**What it is.** A tool that helps people reviewing election-observation reports see what the reports actually support, what is missing, and what still needs a human check. Track 5: Election Observation and Citizen Accountability. Prototype, synthetic data only. **Not approved for real elections.**

**The problem.** Reports arrive as free text. Summaries say "all units opened on time" when reports exist for only some, a missing report gets read as "nothing happened" or as proof of wrongdoing, and sharing a report can expose the observer or publish an accusation against a named person.

**What it does**
1. Keeps every report exactly as sent, with a fingerprint, and never silently changes it.
2. Counts coverage against an explicit expected list ("28 of 40"). Reports that never arrived are shown as **unknown**, never as a problem.
3. The computer suggests claims, a problem category and how serious it seems; **a person confirms, changes or rejects each one**, and every decision is kept.
4. Tests a statement such as "all 40 units opened at 08:30" against the evidence and shows which reports support it. It refuses to judge validity, fairness or fraud.
5. Works in English, Nigerian Pidgin, Hausa, Yorùbá and Igbo (the four Nigerian-language versions are AI-written drafts that no native speaker has checked, and the screen says so), with a help tip on every technical word, larger text, a Listen button that reads screens aloud using voices already on the device (where a suitable voice exists), and drafts that survive going offline.

**Safeguards, by what each judge may care about**
| Lens | What is built | What is not done |
|---|---|---|
| Legal | No legal findings or results; data-protection statement (NDPA 2023); deletion that also removes copies; named human roles and a complaints path | No lawyer has reviewed it; no real lawful basis (synthetic data only) |
| Data / AI | Strict output checks; evidence rules outrank the model; every suggestion shows its reasoning and limits; measured results with their weaknesses (the AI under-rates urgent reports, so the screen never sorts by AI severity) | Small test sets; no second labeller; live model tried only on small samples |
| Civil society | Made-up labels instead of names; no precise location; small counts hidden; "report a problem" with a human answer; five languages | No testing with real observers; translations unreviewed |
| Media | A warning before anything that appears to name a person can be exported; every result says it is based on submitted evidence, not verified fact | The warning is a heuristic and can miss names |
| INEC / electoral | Supports a human review process, never replaces it; no access to any electoral system or restricted data | No institutional input yet |
| Cybersecurity | Role and project scoping on every request; secrets server-side; phone numbers and emails removed before text reaches an outside AI; audit trail without report text | No independent security review or penetration test |

**Honest limits.** Synthetic data; default AI is a simple rule engine; one developer's test sets; no deployment yet; no usability testing; the Nigerian-language text is draft.

**See it run.** `npm install` then `npm run demo`, open http://localhost:5173, sign in as `reviewer@demo.test` (password `demo-password-123`, emulator only). Screenshots: `submission/screenshots/`. Details: `submission/EVIDENCE.md`, `submission/SAFETY_AND_LIMITATIONS.md`, `docs/ROLES_AND_ESCALATION.md`, `docs/DATA_PROTECTION_STATEMENT.md`.
