# Screen and interaction specifications
## Navigation
Project overview; Evidence; Coverage; Conclusions; Verification; Audit; Settings.
Contributor navigation exposes My submissions and My tasks only. Routes below are under /p/:projectId.

| Route | Contents | Primary action |
|---|---|---|
| /overview | Coverage numerator/denominator, unresolved reviews, stale assessments, recent tasks | Add evidence |
| /evidence | Search/filter by processing state, source, time and location; source status text | Upload report |
| /evidence/new | Text/file input, origin, event time, location optional, privacy notice | Submit |
| /evidence/:id | Original/text side by side, proposed claims, spans, revision history | Confirm claim (reviewer) |
| /coverage | Plan/event selector, received vs missing slots, exclusions with reasons | Create follow-up |
| /conclusions | Drafts and reviewed assessments, snapshot freshness | New conclusion |
| /conclusions/:id | Editable statement + scope; atomic assessments with excerpt cards | Check evidence |
| /assessments/:id | Frozen source view, suggestion, rationale, limitations and decision form | Record review |
| /verification | Assigned tasks, due dates, statuses and resolution | Create task |
| /audit | Chronological safe metadata, actor and version | Filter |
| /settings | Membership, plan import, processing configuration, retention | Save permitted change |

## Conclusion flow
Enter text → select event, location scope, plan and cutoff → start analysis → show queued/running status →
render each atomic claim with label, cited sources, coverage facts and limitations → reviewer records
accept/revise/reject with reason → export only current reviewed snapshot. AI never overwrites draft wording.
Offer suggested scoped rewrite separately, e.g. "28 locations have reports consistent with..."; user accepts
explicitly. Do not claim all locations met a condition merely because they submitted any report.

## Source inspection
Click citation opens side panel at exact text span with original page when available. Show extraction
warning and immutable revision. If deleted, show unavailable/stale and block new export. Always show
event time separately from upload time. Corrections create a new revision and invalidate dependent output.

## Required states for every data screen
Initial loading (skeleton); empty with action; filtered empty with reset; network error with retry;
permission denied without identifiers; job failed with safe reason; stale data with refresh/reassess;
unsaved edits preserved after recoverable failure. Distinguish unconfigured AI from provider outage.

## Coverage view
Display "28 of 40 expected opening observations received (70%)", never "70% election verified".
Missing slots marked unknown. Plan changes show banner and affected snapshot counts. No GPS observer
tracking. Table/list is fully usable without map or graph. Audit times localised with explicit timezone.

## Prototype boundary
prototype.html is a self-contained interactive design reference with synthetic seeded data. Navigation,
conclusion scenarios, source drawers and task state are illustrative local interactions. It has no auth,
file ingestion, real model, network access or persistent backend. Implement all contracts in real app.
