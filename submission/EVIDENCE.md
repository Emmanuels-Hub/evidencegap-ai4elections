# Evidence

All numbers below come from commands that were run on 2026-11-28 on one Windows machine against local emulators. Nothing here is a claim about real elections. Where a number looks good, the caveat next to it matters.

## Software checks
| Check | Result |
|---|---|
| Type check | no errors |
| Lint | clean |
| Unit tests (`npm test`) | 319 passed in 28 files |
| Evaluation gates (`npm run eval`) | 8 of 8 gates pass (mock and rules; not a language-model evaluation) |
| Integration tests on the Firestore emulator (`npm run test:integration`) | 27 passed |
| Browser tests with accessibility checks (`npm run e2e`) | 12 passed (read-aloud with a stubbed voice engine, state tile map and masked state, observer screens in Yorùbá, problem reports answered by a reviewer, reviewer flow with export and revoked source, contributor on a 390 px phone, keyboard-only review, membership and permanent deletion, first-run guide, offline queue, language switching, Coverage, Triage and Help at 390 and 600 px) |
| Clean-copy rebuild (`npm run verify-setup`) | passed every step on 2026-11-28 on the tree before the last translation slice (`npm ci`, type check, lint, 301 unit tests, build, gates, 27 integration tests, 9 browser tests); details in `docs/CLEAN_SETUP_REPORT.md` |

Caveats: the first clean-copy run failed at `npm ci` because of an incomplete lockfile entry (fixed, then re-tested; see STATUS.md); one earlier full run of the integration suite failed two tests once under load and passed on rerun; the cause was not found. One browser run failed once on a slow step and passed on rerun. The CI workflow has never run (the project is not in a git repository yet).

## Triage on the organisers' data (127 held-out reports, synthetic labels, one run each)
| | Keyword baseline (mock) | gpt-5.5 (tried earlier, then dropped for cost) |
|---|---:|---:|
| Category accuracy | 100% | 100% |
| Severity exactly right | 59.8% | 33.9% |
| Severity within one level | 100% | 85.0% |
| Urgent reports (severity 3-4) found | 79.6% | 29.6% |

Caveats: the file uses one sentence per category, so category is an easy test. Severity varies within a category without any difference in the wording, so the best any text reader can do is the category's usual level. The live model found under a third of the urgent reports (everything it called urgent was), so the interface never sorts or hides by the AI's severity. Full discussion: `docs/TRIAGE_EVAL.md`. The default model is now `gpt-5.4-mini`; the triage table above was not re-run on it.

## Languages (20 sentences, 5 per language, AI-written, not native-checked)
| Language | Place code right (mock / live gpt-5.4-mini) | Event type right (mock / live) | Invented times |
|---|---|---|---|
| Nigerian Pidgin | 5/5, 5/5 | 1/5, 5/5 | 0 |
| Hausa | 5/5, 5/5 | 1/5, 5/5 | 0 |
| Yorùbá | 5/5, 5/5 | 1/5, 4/5 | 0 |
| Igbo | 5/5, 5/5 | 1/5, 5/5 | 0 |

Caveats: five cases per language is a smoke test, not a measurement. The mock only reads English event words, so its low event-type score shows why a language-aware model is needed, not that the model is accurate. An earlier live run of the same 20 sentences scored lower (one run rejected for an invalid event-type format, which is now tidied by the adapter, one wrong place code and one wrong event type), so results vary run to run. The sentences and labels were written by an AI tool and may be unnatural or wrong. Details: `docs/LANGUAGE_EVAL.md`.

## Organiser data
400 incident reports and 900 polling units loaded locally (a 900-slot plan). A first live run on 40 incidents found the correct unit code in every claim that carried one, set no event time and produced 114 claims; one part of that run was invalidated because the loader had leaked the filed category into the text (corrected and noted in `docs/HACKATHON_DATA_RUN.md`).

## Screenshots
`submission/screenshots/` (captured from the running app by `npm run screenshots`): sign-in, the state tile map, Coverage with the slot field, Triage, report form, Help with the glossary, Coverage in Pidgin with the draft notice, a checked conclusion, and the phone layouts.

## Not done
Native-speaker review of any translation; usability testing with real people; a screen-reader pass; independent security or privacy review; a live-model evaluation on more than small samples; deployment.
