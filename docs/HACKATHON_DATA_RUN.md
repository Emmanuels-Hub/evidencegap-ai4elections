# First run on the organisers' starter data (live model)

Run on 2026-11-24, local emulators, **live provider (OpenAI gpt-5.5, prompt `openai-v1`)**, synthetic data only. Data: `fixtures/hackathon/` (copied from the organisers' public repository on 2026-11-24; fictional; documentation and data CC BY 4.0; SHA-256 in the table). Reproduce with `npm run dev`, `node scripts/seed-demo.mjs`, `node scripts/load-hackathon.mjs 40 300`, then `node scripts/hackathon-measure.mjs` (emulator env vars set).

| File | Rows | SHA-256 |
|---|---:|---|
| incident_reports_synthetic.csv | 400 (first 40 used) | d2baf87302781853c5646dfbafcdcf9a3f580bb034d6dd0c04366b7a9dd0c878 |
| polling_units_synthetic.csv | 900 (first 300 used as an "opening" plan) | 048f894f7fcb7b5adf96683b15dc96d83a64748e557426494951cec9de199195 |

## What was done
- 40 incident reports were turned into report text by the loader: `At fictional polling unit SIM-xxxxx: <description> Reported at HH:MM on D Month YYYY (no time zone stated).` The data carries no time zone, so none was added.
- Each report went through the normal pipeline: extraction by the live model, code-computed spans, schema and citation checks.
- The mock extractor and scope grammar were widened to read five-digit codes (`SIM-00129`); unit tests added.

## Results (n = 40 reports, one run, no repeats, no confidence intervals)
- 40 of 40 reports reached `ready`; 114 claims proposed (about 2.9 per report because the loader text has three sentences).
- Location code: 52 claims carry the correct unit code, **0 wrong**, 62 null (the sentence did not contain the code).
- Event time: **0 set**. The model did not turn "Reported at 15:41 ... (no time zone stated)" into a timestamp.
- Event type: 78 null; the rest are free-form labels (for example `equipment_failure`). **Correction found on 2026-11-24:** the loader used for this run wrote `Category as filed: <category>.` into each report, so those labels were copied from the gold category and say nothing about the model's judgement. The loader no longer does this and this part of the run should be repeated before it is cited. The location-code and no-invented-time results are unaffected.
- 2 reports produced no claim.
- Nothing was confirmed by a human, so coverage from this run is 0 of 300; incident reports are not opening observations.

## What this does and does not show
- It shows the pipeline accepts organiser-format data with the live model and that the safety checks held on these 40 cases (no fabricated time, no wrong code).
- It does **not** measure triage accuracy (5B): the product does not classify incident category or severity yet, and the claim labels here are the model's, not compared against the data's `category` or `severity_0_4` columns.
- Gold for this run is only the unit code that the loader itself wrote into the text, so the location result is close to a format check.
- The report format and prompt were written by us; results would change with other formats.

## Next
Build a human-confirmed triage suggestion (category and severity) and score it against `category` and `severity_0_4` on a held-out split, with per-category recall; widen the sample beyond 40; repeat runs to see variation.
