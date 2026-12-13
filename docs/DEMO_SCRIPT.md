# Five-minute demonstration (matches the implemented application)
Synthetic data only. The page banner reads "SYNTHETIC DATA" and "AI provider: MOCK (deterministic, not a real model)"; say so out
loud. Never describe a result as "verified" or coverage as "70% of the election verified".

## Setup (before the audience arrives, about two minutes)
Terminal 1 starts the emulators and the web app: `npm run dev` (web at http://localhost:5173).
Terminal 2, with the emulators running, seeds users and the scenario through the real API (takes about a minute):
```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run seed-demo
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run load-scenario
```
Sign in as `reviewer@demo.test` (password in `scripts/seed-demo.mjs`, emulator only). `admin@demo.test` can import and amend plans;
`contributor@demo.test` sees only its own submissions and tasks. If you rehearse, reset first (or restart the emulators): the
second run of a scripted step may say "already submitted" because identical content is deduplicated.

## Script
- **0:00 The problem.** Open **Coverage**. "28 of 40 (70%)" with the denominator spelled out: 40 applicable expected slots. The 12
  missing slots are listed as *unknown, not proof of misconduct*. Coverage counts reviewer-confirmed observations only.
- **0:45 A source and its claim.** Open **Evidence**, then one item. Show the extracted text, the status "Text extracted (not
  verified)", the source marked *unverified*, received time and event time shown separately, and the proposed claim with the exact
  sentence it came from (mock extractor: say so). Nothing counts until a reviewer confirms the mapping.
- **1:30 Repeated reports.** Submit a reworded copy of an existing report for the same polling unit, confirm both claims if
  needed, open **Related reports** and press *Find related reports*. A "Similar wording (origin unknown)" or "Possible duplicate"
  suggestion appears. Point out that accepting it never says the sources are independent or dependent.
- **2:10 A conclusion that is too strong.** Open **Conclusions**, save "All 40 polling units opened at 08:30." and *Check against
  evidence*. Result: **Insufficient evidence**, 28 supporting, 12 without a confirmed observation, with the limitation text. Then
  save "Reports for PU-001 to PU-028 state opening at 08:30. The election was free and fair." and check it: the first claim is
  **Supported** (by the submitted evidence, with cited excerpts), the second is **Out of scope**. One supported clause does not
  certify the paragraph.
- **2:50 A follow-up.** Open **Verification** and create a task, for example "Obtain a report for PU-029". It can stay unassigned,
  or be assigned to a person chosen from the member picker. As the contributor, only assigned tasks appear.
- **3:20 A conflicting report.** Submit "At fictional polling unit PU-001, voting opened at 10:20 WAT on 1 December 2026.", wait for
  the claim, confirm it as reviewer, run *Find related reports*: a **Possible contradiction** with both excerpts and "a reviewer
  must decide". Back in **Conclusions** the earlier PU-001..PU-028 assessment now shows **STALE**; re-run it and it becomes
  **Mixed**, because PU-001 now has opposing evidence. The old assessment stays visible.
- **4:00 A decision and an export.** Accept the fresh assessment (a reason is optional for accept, required for revise or reject).
  *Export Markdown* is enabled only now; download it. Show the snapshot ID and hash, "Validation status: validated", the coverage
  denominator, the cited excerpts, the MOCK and SYNTHETIC notices, and "copies already downloaded cannot be recalled". Optionally
  withdraw one cited source on its evidence page and return to show the assessment **INVALIDATED** and the export no longer
  downloadable.
- **4:40 Evidence about the evidence.** Open `docs/EVAL_REPORT.md`. Read the first box aloud: it measures the mock and the
  deterministic rules on 130 author-written synthetic cases, not a language model, with no second labeller. Quote what held
  (no critical unsupported claim labelled supported, exact coverage, exact citations, every invalid model output rejected) and what
  did not (paraphrase extraction, closing events, over-extraction). Distinguish this prototype from operational adoption.

## Rules for the presenter
- Never present a saved or mock result as live model output. If anything fails, say so and show the failed-job screen (it names a
  safe error and offers Retry); do not pretend.
- Do not claim the system detects fraud, validity, voter identity or official results. It cannot, by design.
- Everything shown is local, synthetic and unaudited by a human accessibility review. It is not production ready.

- **Optional, admin only: people and deletion.** As `admin@demo.test` open **Members**, add `newcomer@demo.test` as a contributor
  (the account exists; nobody is emailed), see that account sign in at once, then revoke it. Try revoking yourself: the last admin
  is protected. On an evidence page choose *Delete permanently*, give a reason and type the confirmation. The evidence disappears
  immediately, the purge completes in the background and **Deletions** shows the ledger entry. This is synthetic data on local
  emulators; it only shows the mechanism.
