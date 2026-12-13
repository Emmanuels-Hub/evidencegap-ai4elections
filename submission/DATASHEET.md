# Datasheet: EvidenceGap data

Updated 2026-11-28. Four datasets are used. All are synthetic.

## A. Demo scenario (`fixtures/scenario.json`)
1. **Motivation:** exercise the claim, coverage and conclusion-checking pipeline without real data. Created for this project with an AI assistant (Claude Code).
2. **Composition:** 40 fictional polling-unit slots and 28 fictional one-sentence reports. No personal data.
3. **Collection:** written by hand; nothing scraped.
5. **Uses:** testing and demonstration. Must not be used to draw conclusions about real elections, places or people.

## B. Evaluation cases (`fixtures/eval/`, except multilingual)
Composition: 130 hand-written cases (30 extraction, 30 relationship pairs, 60 conclusions, 10 coverage), split into development and holdout by scenario family (holdout at least 20%), with SHA-256 hashes in `docs/EVAL_REPORT.md`. Limitations: one author, no second labeller, the holdout was read after the first run so it is not blind, one template style (`PU-###`, "WAT"), English only, too small for confidence intervals.

## C. Multilingual sentences (`fixtures/eval/multilingual.json`)
Composition: 20 one-sentence reports, 5 each in Nigerian Pidgin, Hausa, Yorùbá and Igbo, with an expected place code and event type. **Written by an AI tool; not checked by native speakers.** The wording may be unnatural or wrong and the labels are the author's reading. A smoke test, not a benchmark.

## D. Organisers' starter data (`fixtures/hackathon/`)
Source: the #AI4Elections Hackathon public repository (Rise Networks), `data/synthetic/`, copied 2026-11-24. Licence: CC BY 4.0 (see `fixtures/hackathon/ATTRIBUTION.md`). Files used: `incident_reports_synthetic.csv` (400 rows, SHA-256 `d2baf87302781853c5646dfbafcdcf9a3f580bb034d6dd0c04366b7a9dd0c878`), `polling_units_synthetic.csv` (900 rows, SHA-256 `048f894f7fcb7b5adf96683b15dc96d83a64748e557426494951cec9de199195`) and its data dictionary. Use here: triage scoring (split by hash of the incident id: 273 development, 127 held out; only the description is shown to the provider) and a 900-slot coverage plan. Not used: the held-out anomaly labels, which belong to another track. Limitations: descriptions are one fixed sentence per category and severity varies without any difference in wording; timestamps carry no time zone; see the organisers' data dictionary.

## Distribution, maintenance, personal data
All data files live in the repository. Maintenance: the team; no update schedule. Errors: open an issue. No dataset contains personal or sensitive data; demo accounts and emails use `@demo.test` and work only in the emulator.
