# Implementation backlog
Each ticket needs code, failure states, relevant tests and STATUS evidence. IDs map to PRD.

| Ticket | Milestone | Work | Acceptance |
|---|---|---|---|
| B01 | M0 | Scaffold apps and local emulator orchestration | Documented make commands actually run |
| B02 | M0 | Firebase token verification/emulator + role checks | AT-01, contributor isolation |
| B03 | M0 | Firestore rules, indexes, zod contracts and typed DTOs | Rules tests and schema validation |
| B04 | M1 | Signed upload, quarantine and checksum | AT-02/03; oversized and malformed files |
| B05 | M1 | Outbox + Cloud Tasks jobs and status polling | Crash/retry/cancel without duplicated effects |
| B06 | M1 | Evidence list/detail with private source viewer | Permission checked on all downloads |
| B07 | M2 | Plan preview/commit and exclusions | AT-19; duplicate location/window validation |
| B08 | M2 | Text extraction and claim confirmation | AT-04; Unicode citation offsets |
| B09 | M2 | Coverage service and missing-slot view | AT-07/08; distinct slot counting |
| B10 | M3 | Related-report candidate generation | AT-18; no independence assertion |
| B11 | M3 | Contradiction suggestion + review screen | AT-05/06 |
| B12 | M3 | Assignment and task resolution | AT-14; contributor scope |
| B13 | M4 | Provider adapter, mock/live modes | AT-15/16; explicit mode badge |
| B14 | M4 | Snapshot/retrieval and conclusion analysis | AT-09/10/11 |
| B15 | M4 | Versioned human decisions | AT-12/13 |
| B16 | M5 | Markdown/JSON export and invalidation | No stale or withdrawn evidence export |
| B17 | M5 | Responsive/keyboard/error states | AT-17; focus and announcements |
| B18 | M6 | Eval runner, blind set and results report | Metric definitions and critical gate evidence |
| B19 | M6 | Complete demo and reproducible setup | Fresh environment build through export |
| B20 | M7 | Retention/purge/backup restoration | Derived data and deletion ledger verified |
| B21 | M7 | Load/security/pilot tests | Documented operational envelope |
| B22 | M8 | Optional anchoring adapter | Tamper and correction tests; off-chain privacy |
| B23 | H1 | Import all 900 organiser polling units as a plan (raise or batch the 400-slot cap) | Coverage exact on the full list; validation tests |
| B24 | H1 | Incident intake from organiser CSV format (category, severity, reporter type, verified flag kept as metadata, not trusted) | Metadata never treated as ground truth |
| B25 | H1 | AI triage suggestion (category, severity 0-4) with rationale; human confirms or changes; append-only decision | Held-out scoring report; AI cannot auto-sanction or auto-publish |
| B26 | H1 | Names-of-individuals guard at review and export (warn, require explicit acknowledgement) | Red-line test: a named accusation cannot be exported silently |
| B27 | H1 | Aggregation with minimum group size before any area-level view | No cell under the threshold is shown |
| B28 | H2 | i18n framework, five locales (en, pcm, ha, yo, ig), language switcher, locale formats | No hard-coded UI strings; missing-key test |
| B29 | H2 | Translation review workflow: draft / reviewed status per string and language, reviewer name kept off the public UI | A string cannot show as reviewed without a sign-off record |
| B30 | H2 | Report language field and multilingual extraction prompt; per-language eval slice | Per-language results with n; no pooled number hiding a weak language |
| B31 | H3 | Shared component library (field, card, chip, empty state, step guide, info tip, glossary) and icon set | Used on every screen; axe clean |
| B32 | H3 | Plain-language rewrite of all screens and errors, with example text beside technical terms | Reading-level check and review by a non-engineer |
| B33 | H3 | First-run guide and contextual help | Test participants complete the main task unaided |
| B34 | H3 | Icon-first low-literacy mode and large-text mode | Works at 200% zoom and 320 px |
| B35 | H3 | Offline drafts and queued submit (keeps text, sends once, idempotent) | Offline test: no loss, no duplicate |
| B36 | H4 | Provider settings per task, secrets only server-side, cost and latency metering | Keys never reach a client or a log |
| B37 | H4 | Pre-send redaction of obvious personal data (phones, emails) | Redaction test cases pass; documented limits |
| B38 | H4 | Side-by-side provider evaluation on the same held-out cases | One report per provider, same metrics |
| B39 | H5 | Submission package: problem statement, cards, data sheet, README, video script | Organiser checklist complete |
| B40 | H5 | Clean-machine run from the README, hosted demo if approved | A person not on the team runs it |
