# Multilingual check (H2)

Run 2026-11-28 with `npm run eval-languages -- mock` and `npm run eval-languages -- live` (model `gpt-5.4-mini`, prompt `openai-v1`). Raw output: `docs/language-eval-mock.json`, `docs/language-eval-live.json`.

**Data:** `fixtures/eval/multilingual.json`, 20 one-sentence reports (5 each in Nigerian Pidgin, Hausa, Yorùbá, Igbo) with an expected place code and event type (opening, closing, or neither). **The sentences and labels were written by an AI tool and have not been checked by native speakers.** They may be unnatural or wrong. Five cases per language is a smoke test: one case is 20 percentage points, so no figure here is an accuracy estimate.

The reporter's declared language is sent to the model as a hint ("the text is written in Hausa, possibly mixed with English; copy quotes exactly; do not translate"). Quotes are located in the original text by code, so a translated or altered quote is rejected.

## Results
| Language | Place code right | Event type right | Invented times | Rejected outputs |
|---|---|---|---|---|
| Mock: Pidgin, Hausa, Yorùbá, Igbo | 5/5 each | 1/5 each | 0 | 0 |
| Live, run 2: Pidgin | 5/5 | 5/5 | 0 | 0 |
| Live, run 2: Hausa | 5/5 | 5/5 | 0 | 0 |
| Live, run 2: Yorùbá | 5/5 | 4/5 | 0 | 0 |
| Live, run 2: Igbo | 5/5 | 5/5 | 0 | 0 |

An earlier live run on the same sentences (before the adapter tidied event-type formatting and told the model the format) gave: Pidgin 4/5 place code with one output rejected for an invalid event-type format, Hausa 5/5 and 5/5, Yorùbá 5/5 and 4/5, Igbo 4/5 and 5/5. Results vary from run to run.

## What this shows and does not show
- The pipeline accepts text in these languages, never invented a time, and failed closed on the one malformed output.
- The mock extractor cannot read event words in these languages (it understands only English "opened/closing"), which is why a language-aware model is needed for them.
- Misses: the Yorùbá closing sentence ("Wọ́n ti PU-048 ní kùtùkùtù") was read as the wrong event type in both runs; the first run missed a place code in one Igbo sentence.
- It does **not** test messy real reports, code-switching, spelling variation, dialects, or low-literacy text. A per-language result with this few cases must not be quoted as accuracy.

## Interface translations
All interface text (about 270 strings) and all 18 glossary terms are drafted in Pidgin, Hausa, Yorùbá and Igbo (`apps/web/src/i18n/`). A test checks that every language has every string with the same placeholders. A language shows as **draft** until a native speaker signs it off in `REVIEW_STATUS` (`apps/web/src/i18n/core.ts`) with a name and date; nobody has. The observer-facing screens (report form, report detail, upload errors, My tasks) are translated. Screens used mainly by analysts and admins (claims review, related reports, conclusion results, audit, members, deletions, plan, export) and error messages from the server still show English, and the notice at the top says so.
