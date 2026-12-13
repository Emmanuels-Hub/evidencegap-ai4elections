# State machines and concurrency

## Evidence processing
`received → quarantined → extracting → ready` or `failed`. A quarantined upload cannot be downloaded by
ordinary members or supplied to AI. A failed parse retains its receipt and safe error; a retry creates a
new attempt for the same revision. `ready` means extraction completed, not verified or true.
Eligibility is orthogonal: active, excluded, withdrawn, deletion_pending, deleted. Only active material
is available to retrieval. Excluded material remains visible to authorised reviewers with its reason.

## Analysis runs
`queued → running → succeeded | failed | cancelled`. Retry failed jobs as a new attempt with a stable
logical operation key; retain attempt logs. A terminal successful attempt cannot be overwritten by a late
retry. Check snapshot eligibility immediately before commit. Cancelled runs cannot publish results.

## Claim and relationship review
`proposed → accepted | rejected`; a correction creates a revision and supersedes the earlier decision.
For claims, accepted means confirmed extraction/mapping. It does not certify source authenticity.
Record reviewer, time, reason and previous revision. Acceptance of a possible contradiction preserves the
description as an unresolved conflict unless reviewer supplies an explicit resolution with evidence.

## Conclusion assessment
Model output produces `proposed`; reviewer can `accept`, `revise` or `reject`. Only accepted/revised
decisions can export, and only if current. `fresh | stale | invalidated` is an independent field.
New relevant evidence marks stale. Withdrawal/deletion of cited evidence invalidates. Plan changes mark
affected assessments stale. Reassessment creates a new run, snapshot and assessment, never alters old output.

## Verification task
`open → in_progress → resolved`, or `open/in_progress → cancelled`. Analyst/reviewer/admin may reopen a
resolved task with a reason. Resolution requires explanatory text; evidence links are required when the
resolution claims a newly observed fact. Assigned contributor may add permitted evidence and change their
own task from open to in_progress or submit a resolution. A reviewer accepts substantive resolution;
until then use `resolution_pending`. Cancellation and reassignment require analyst+ and a reason.
Unassigned tasks remain visible to analyst+, not all contributors. Due dates do not auto-resolve tasks.

## Export
`queued → building → ready | failed`; any dependency withdrawal/deletion produces `invalidated`.
Check current decision and source eligibility at request, during build and at every download. Previously
downloaded files cannot be retracted. Include a snapshot ID, generation time and validation status in files.

## Concurrency
Use Firestore transactions and revision compare-and-swap. Reject stale mutations with 409 and return a
safe current version, allowing user to reload while retaining draft text. Never last-write-wins reviewer
decisions. Outbox effect uniqueness is enforced by deterministic effect-key documents created in the
committing transaction, not solely by Cloud Tasks task names. A job that loses its
lease must not overwrite a newer committed revision. Serialize audit sequence assignment per project.
