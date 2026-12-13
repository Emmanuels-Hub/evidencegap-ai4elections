# System Card: EvidenceGap

Updated 2026-11-28. Numbers come from commands recorded in `submission/EVIDENCE.md`; none of them is an accuracy claim about real elections.

## Summary
Source-traceable election evidence review. It extracts proposed claims from submitted reports, suggests a triage category and severity, computes coverage against an explicit expected-observation plan, suggests relationships between reports, and checks draft conclusions against a frozen snapshot of reviewer-confirmed evidence. People confirm or reject every claim and triage suggestion and decide every assessment. Stack: React, Tailwind, Firebase (Functions, Firestore, Storage, Auth). One provider interface with two implementations: a deterministic mock (default) and an optional live provider (OpenAI, model `gpt-5.4-mini` in the evaluations and `gpt-5.4-nano` configured for the hosted demo, which currently runs the labelled mock AI to avoid cost, strict JSON-schema output, no tools). Built with Claude Code.

## Intended use
Primary users: observation coordinators and reviewers working with observer reports. Tasks: structure reports, show what was and was not received, sort reports for review, check whether a statement goes beyond the evidence.
Out of scope: declaring results, judging whether an election was valid or fraudulent, identifying people, persuasion, profiling, any live electoral system, acting on a report without a person.

## Training and data
No model was trained or fine-tuned. Data (all synthetic): a fictional 40-location scenario with 28 reports; 130 hand-written evaluation cases; 20 AI-written multilingual sentences; the organisers' starter data (400 incident reports, 900 polling units, CC BY 4.0). See `submission/DATASHEET.md`.

## Evaluation
- Release gates on the mock and rules: 8 of 8 pass (no critical universal claim labelled supported; citations exact; invalid model output always rejected; coverage exact; no invented event time; no cross-project leak; gold labels never reach the system under test; dataset integrity).
- Triage, 127 held-out organiser reports: category 100% for the mock and for gpt-5.5 (the data uses one sentence per category); severity exactly right 59.8% (mock) and 33.9% (gpt-5.5); the model found 29.6% of urgent reports. Not re-run on the current default model.
- Languages, 20 sentences (5 each in Pidgin, Hausa, Yorùbá, Igbo), live `gpt-5.4-mini`: place code right 20/20, event type right 19/20, no invented time. Results varied between two runs. Five cases per language is a smoke test.
No confidence intervals: the samples are too small.

## Error analysis
Mock over-extracts sentences containing digits and cannot read event words outside English. The live model under-rates severity relative to the file's labels, and read one Yorùbá closing sentence as the wrong event in both runs. One live output was rejected because an event type contained a space; the adapter now tidies it.

## Fairness and bias
Five interface languages; the four Nigerian-language translations are AI drafts, unreviewed by native speakers. Dialect, code-switching and low-literacy input are untested. Results are shown per language with their sample sizes, never pooled.

## Uncertainty and abstention
No probability of truth is produced. Output is a label (supported, contradicted, mixed, insufficient, out of scope) with its limits, or a triage suggestion with a rationale. Where a scope cannot be checked, the claim is not evaluated. Unknown and processing failure are different states. Invalid model output fails closed and stores nothing.

## Human oversight
Human roles, error handling, complaints and escalation are written down in `docs/ROLES_AND_ESCALATION.md`. Anyone signed in can use "Report a problem"; a reviewer answers it and the person sees the answer.
Reviewers confirm claims and triage suggestions and record assessment decisions as append-only revisions with a reason. Evidence rules override the model's label. The audit trail records actions without evidence text. An export of text that appears to name a person needs an explicit acknowledgement.

## Ethical and legal considerations
Nonpartisan; synthetic data only; missing reports are "unknown, not proof of misconduct"; similar wording is a review signal, not proof of dependence. Phone numbers and emails are removed before text reaches the provider; names are not. Real use needs an NDPA 2023 assessment and electoral-law review.

## Maintenance
Prototype; no monitoring or retraining plan. Cost control: live calls are opt-in; usage (token counts and timing only) is logged per call. Contact: team representative (to be added).
