# Methodology

## Approach
1. **Evidence first.** Intake validates size and type, stores the original privately with a SHA-256, and creates an immutable text revision. Spans and quotes always point at exact characters of a specific revision.
2. **AI proposes, people decide.** One provider interface has a deterministic mock (default) and a live OpenAI provider (strict JSON-schema output, no tools, personal contact details removed before sending). Code, not the model, computes spans, citations, times and counts. Any invalid output fails closed and no verdict is stored.
3. **Coverage by an explicit plan.** A versioned expected-observation plan is the denominator. Coverage is recomputed from person-confirmed claims. Unknown and failure are different states.
4. **Conclusion checking with evidence rules above the model.** A draft is split into atomic claims, each scoped (all, listed, any; place, event, time), evaluated against a frozen snapshot by deterministic rules, then explained by the provider. If the model disagrees with the rules, the rules win and the override is shown.
5. **Safeguards as code.** Organisation and project scope on every server call, role checks, append-only decisions, audit trail without evidence text, personal-data warning with an export gate, small-count suppression, permanent deletion with a minimal restore ledger.
6. **Inclusion.** A glossary of 18 terms in plain language, help tips, a first-run guide per role, larger text, offline drafts, and an interface translated into four Nigerian languages as drafts with a visible review status.

## Data
Synthetic only. (a) A 40-location, 28-report scenario written for this project. (b) 130 hand-written evaluation cases (`fixtures/eval/`). (c) 20 short multilingual sentences (`fixtures/eval/multilingual.json`), AI-written and not native-checked. (d) The organisers' starter data (`fixtures/hackathon/`, CC BY 4.0): 400 incident reports and 900 polling units, used for triage scoring and a 900-slot plan.

## Evaluation method
- **Release gates** (`npm run eval`): eight pass/fail checks on the mock and rules, such as no critical universal claim labelled supported, citations exact, every invalid model output rejected, coverage exact, no invented event time, no cross-project leak.
- **Triage** (`npm run eval-triage`): split by hash of the incident id (273 development, 127 held out), the provider sees the description only, gold is the file's own category and severity.
- **Languages** (`npm run eval-languages`): 5 sentences per language, checking that the claim is found, the place code and event type are right, and no time is invented.
- **Behaviour in a browser** (`npm run e2e`): the real app against emulators with axe-core accessibility checks at 390 and 1440 px, keyboard use, offline queue, language switching, deletion and export.

Results and their limits: `submission/EVIDENCE.md`.
