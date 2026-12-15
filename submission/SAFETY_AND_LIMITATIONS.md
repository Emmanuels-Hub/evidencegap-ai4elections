# Safety, Privacy and Limitations Statement: EvidenceGap

Updated 2026-11-28. Items are unchecked where they have not been verified. **Not signed:** the team representative must sign section 6.

## 1. Compliance with hackathon rules
- [x] No live or institutional system accessed or tested (local emulators, and optionally the OpenAI API with synthetic text)
- [x] Only synthetic data used (a fictional 40-location scenario, hand-written evaluation cases, and the organisers' synthetic starter data)
- [x] Nonpartisan by design; no persuasion or microtargeting
- [x] Human oversight: the system proposes, people decide; every decision is a separate, kept revision
- [ ] Team signature below

**AI assistance disclosure.** The code, tests, documents and the Pidgin, Hausa, Yorùbá and Igbo translations were produced with Claude Code (Anthropic). The optional live provider calls OpenAI (`gpt-5.4-mini` in the evaluations, `gpt-5.4-nano` configured for the hosted demo, which currently runs the labelled mock AI to avoid cost; `gpt-5.5` was tried earlier) through a server-side key. The default provider is a deterministic mock that makes no outside calls.

## 2. Risk register
| Risk | Who could be harmed | Likelihood | Impact | Mitigation | Residual |
|---|---|---|---|---|---|
| False positive: an unreliable claim is confirmed | Public, if an export is misused | Medium | High | Only reviewer-confirmed claims count; exports say "not independently verified"; evidence rules outrank the model | Reviewer error remains |
| False negative: a real problem is not surfaced | Affected voters and observers | Medium | High | Missing reports are shown as "unknown", never as clean or as misconduct | Cannot find what was never reported |
| AI under-rates urgent reports | Voters and observers | High | High | On the organisers' data the model found 29.6% of severity 3-4 reports. The interface never sorts or hides by AI severity; every suggestion needs a person | A reviewer could still skim past an item |
| A report names an individual and is exported | People named in reports | Medium | High | Heuristic warning on triage items; an export of such text needs an explicit acknowledgement; exports are labelled unverified | The check misses names without titles and flags some innocent text |
| Re-identification of reporters | Observers and citizens | Low to medium | High | Pseudonym field, no filenames stored, no GPS, phone numbers and emails removed before text goes to an outside AI, permanent deletion with a minimal restore ledger, small counts hidden | Contributors still sign in with an email account; names in text still reach the provider |
| Bias against languages and groups | Non-English reporters | High | Medium | Five interface languages, a declared report language passed to the model, per-language results shown with their tiny sample sizes | Translations are AI drafts, never checked by native speakers; only 20 test sentences; messy real text untested |
| Wrong or misleading translation of safety wording | Users of the translated interface | Medium | High | Every non-English language is labelled a draft with the English wording shown beside the notice; English stays the source | Not reviewed by native speakers |
| Prompt injection inside evidence | System users | Medium | Medium | Evidence is passed as tagged untrusted data, the model has no tools, output must pass strict schemas, quotes and citations are verified by code | A model can still be nudged to a wrong suggestion; review catches it |
| Read-aloud mispronounces words, or makes an unreviewed translation sound authoritative | Listeners with low literacy | Medium | Medium | Uses only voices on the device (no text leaves it); no button when a language has no local voice; Pidgin is labelled approximate; the draft-translation notice stays on screen; recorded clips only for sentences a named reviewer approved (none yet), made at build time with Azure AI Speech, never from report text; `docs/SPEECH_OPTIONS.md` | Device voices for Nigerian languages are scarce and unchecked; accents and tone marks may be wrong; never tried on a real phone |
| Over-reliance on labels | Reviewers | Medium | High | Labels are suggestions; each shows its limits; "supported" means supported by the submitted evidence only | Human behaviour |
| Misuse to claim election validity or fraud | Public | Low | High | Such scopes are refused as `out_of_scope` | A user can still misquote an export |
| Drafts and queued reports kept in the browser | Reporters on shared devices | Medium | Medium | Removed on send and on sign-out; text only; the screen says where it is kept | Anyone using the same browser profile before sign-out can read it |

## 2b. Human roles, errors, complaints and harm
Named roles, how errors and complaints are handled, and escalation are in `docs/ROLES_AND_ESCALATION.md` (team: Emmanuel Audu, software engineer, and Daniel Audu, research and system architect). In the software, anyone signed in can use **Report a problem**; it goes to the reviewer role, the person sees when it is answered, closing needs a written reason, and a closed report never changes. The audit trail records that a report was filed and handled, never its words. Proposed response targets (not measured): privacy or harm reports the same working day, others within three working days. Not yet tested with real users.

## 3. Privacy and data protection
- Personal data handled: member emails (visible to admins), pseudonymous source labels, and free text that reporters write (may contain anything).
- Minimisation: no original filenames, no precise location, no reporter identity beyond the pseudonym field.
- Outside AI: only the report text, with phone numbers and emails replaced by placeholders. Names are not removed. Usage logs record sizes and timing, never text.
- Retention and deletion: admins can permanently delete evidence; derived data, triage suggestions and cited quotes are purged; a minimal ledger of ids, hash and times remains so a restore cannot bring it back. Downloaded exports cannot be recalled.
- Access: organisation and project scope enforced on the server; clients never write the database directly.
- A data-protection statement is in `docs/DATA_PROTECTION_STATEMENT.md` with proposed (not automatic) retention periods. No lawful basis has been decided; none is needed for synthetic data. Real use needs an NDPA 2023 assessment and legal review.

## 4. Known limitations
- The default AI is a fixed-rule mock. The live model has been tried only on small synthetic samples (127 triage reports, 20 multilingual sentences, a 40-report run).
- Severity suggestions are weak on the organisers' data (33.9% exact for the model tried, below the 59.8% a category-average baseline gets).
- All four Nigerian-language translations are AI drafts. No native speaker has checked any of them. Several screens (audit, members, deletions, conclusion results, server error messages) are still English only.
- The evaluation cases were written by one author with an AI tool; there is no second labeller.
- No PDF or image text extraction; no malware scanning; web only.
- No independent security review, no penetration test, no human screen-reader review, no usability test with real people.
- Coverage depends on an expected-observation plan supplied by an admin; a wrong plan gives a wrong denominator.
- Not deployed anywhere; the CI workflow has never run.

## 5. Conditions for further testing
Independent security and privacy review; native-speaker review of every translation; usability testing with real observers, including low-literacy users; a live-model evaluation on approved data with a second labeller; legal review under NDPA 2023 and electoral law; partner sign-off; a retention policy.

## 6. Statement
"This prototype is not approved for operational electoral deployment."

Signed: ______________ (team representative), date: ______________
