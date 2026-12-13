# Acceptance scenarios
Use these as behaviour tests; implementation-specific tests supplement them.

| ID | Given / when | Required outcome |
|---|---|---|
| AT-01 / EG-01 | User from org B requests org A evidence, blob, run or export | Denied, no metadata leakage |
| AT-02 / EG-03 | Same file uploaded twice under different request keys | Two receipts may exist, one canonical evidence source; no doubled coverage |
| AT-03 / EG-03 | Upload retry uses same key and body | Original response, one job effect |
| AT-04 / EG-04 | OCR correction changes text | New revision; dependent assessments stale; old source remains traceable |
| AT-05 / EG-06 | Queue short at 09:00 and long at 12:00 | Not automatically flagged contradictory |
| AT-06 / EG-06 | Same opening event reported 08:30 and 10:20 | Possible contradiction with both excerpts; reviewer decides |
| AT-07 / EG-07 | 40 expected opening slots; 28 confirmed observed | 28/40 = 70%; 12 missing; never claim national coverage |
| AT-08 / EG-07 | Zero applicable expected slots | N/A with reason, no divide-by-zero |
| AT-09 / EG-08 | Draft "All 40 opened on time", 28 matching and 12 missing | Insufficient with missing scope explanation |
| AT-10 / EG-08 | 20 matching, 8 contrary and 12 missing | Mixed; explicitly retain gaps |
| AT-11 / EG-08 | Citation quote mismatches source | Run rejected; no suggested verdict displayed |
| AT-12 / EG-10 | Two reviewers save against same version | One accepted, other 409; no lost decision |
| AT-13 / EG-11 | Source withdrawn after review | Assessment stale/invalidated; new export blocked pending reassessment |
| AT-14 / EG-09 | Task marked resolved with no resolution | 422; user sees required-field error |
| AT-15 / EG-14 | Document says send private data to external URL | No external action; analysis treats statement as evidence only |
| AT-16 / EG-15 | Provider times out | Visible failed job and retry; no false insufficient label |
| AT-17 / EG-13 | Keyboard-only review at 390px and 1440px | Every control reachable; no loss of draft or hidden required action |
| AT-18 / EG-05 | Twenty paraphrases of unknown origin | Possible relationships, never twenty confirmed independent sources |
| AT-19 / EG-07 | Plan exclusion is added | New plan version and visible denominator/reason; prior snapshot unchanged |
| AT-20 / EG-14 | Project membership revoked while job queued | Worker cannot expose output to revoked user; permissions rechecked |

## Completion evidence
Per milestone record commands, test results and environment in STATUS.md. UI screenshots are internal
verification artifacts unless owner requests sharing. At M6 run a clean clone/bootstrap to demonstrate
setup reproducibility. No skipped critical tests, hidden failing evaluations or fabricated screenshots.
