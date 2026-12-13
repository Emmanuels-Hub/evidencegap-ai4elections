# Incident triage: held-out scoring (H1)

Run 2026-11-24 with `npm run eval-triage -- mock` and `npm run eval-triage -- live` (model `gpt-5.5`, prompt `openai-v1`). Raw numbers: `docs/triage-eval-mock.json`, `docs/triage-eval-live.json`.

**Data:** the organisers' `incident_reports_synthetic.csv` (400 fictional rows, CC BY 4.0; SHA-256 in `docs/HACKATHON_DATA_RUN.md`). Split by `sha256(incident_id)`: 273 dev, **127 holdout**. The provider sees the incident **description only**; the filed category, severity, reporter type and flags are never sent. Gold is the file's own `category` and `severity_0_4` columns: synthetic labels, not human judgements. The mock's keyword rules were written from the dev split only.

## Results on the 127 held-out reports (one run each, no confidence intervals)

| Measure | Mock keyword baseline | Live gpt-5.5 |
|---|---:|---:|
| Category accuracy | 100.0% | 100.0% |
| Macro-F1 over the 7 categories present | 100.0% | 100.0% |
| Severity exact match | 59.8% | **33.9%** |
| Severity within 1 level | 100.0% | 85.0% |
| Severity mean absolute error | 0.40 | 0.81 |
| Urgent (severity 3 or 4): precision / recall | 91.5% / 79.6% | **100% / 29.6%** |
| Invalid outputs / errors | 0 / 0 | 0 / 0 |
| Time for 127 reports | under 1 s | 52.5 s (6 in parallel) |

Reference points for severity: always answering the most common severity gives 21.3%; knowing the true category and answering that category's most common severity (from dev) gives 59.8%.

## What this means
- **Category is not a hard test.** Every description in this file is one of a few fixed sentences, one per category, so any reasonable method scores 100%. This shows the pipeline works and the safety checks hold; it does not show the model would sort messy real reports well. Messy, multilingual and code-switched text has not been tested.
- **Severity cannot be read from this text.** Within a category the file's severity varies without any difference in the wording, so the best a text-reader can do is the category's usual level (59.8%). GPT-5.5 scored below that because it judges severity by the words (for example it rates a late delivery as low), and the file's labels do not follow the words.
- **The model under-calls urgent reports:** it found 29.6% of the severity 3-4 reports, though everything it called urgent really was (100% precision). If a reviewer queue were sorted by the model's severity, many urgent items would sit low in it. So the interface does not sort or hide by AI severity, shows every suggestion for a person to confirm, and the roadmap keeps severity as "suggestion only".
- **Synthetic labels:** a score against synthetic severity says little about real urgency. Treat severity here as an engineering check, not evidence about real incidents.

## What is not measured
Real or messy text, other languages (Hausa, Yoruba, Igbo, Pidgin), reviewer time saved, agreement between human reviewers, repeat-run variation, cost. The summary table in the product counts only person-confirmed items and hides any count under 5.

## Reproduce
`npm run eval-triage -- mock`; for live set `OPENAI_API_KEY` and `OPENAI_MODEL` in `apps/functions/.env.local` (git-ignored) and run `npm run eval-triage -- live`.
