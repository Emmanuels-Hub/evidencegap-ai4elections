# Domain semantics — authoritative
## Entities
Evidence: submitted original and immutable revisions, not a verified fact.
Source: origin supplied by a contributor; identity claims may be unverified. Use pseudonymous IDs.
Claim: one proposition with subject/event, location, time or interval, predicate, value and source span.
Relationship: proposed or reviewed connection between claims/evidence; never silently merge originals.
Coverage plan: versioned expected set of (location, event, time window), including exclusions and reasons.
Assessment: immutable model run against an evidence snapshot and conclusion version.
Decision: human acceptance, revision or rejection, attached to an assessment version.

## Assessment labels
| Label | Meaning within snapshot |
|---|---|
| supported | Relevant admissible evidence supports the claim and scope; no unresolved material contradiction |
| contradicted | Relevant evidence supports an incompatible proposition; does not imply absolute falsehood |
| mixed | Supporting and opposing evidence both exist |
| insufficient | Evidence does not cover scope, is unclear, or cannot justify the conclusion |
| out_of_scope | Claim cannot be evaluated by this project's plan or allowed evidence |

`processing_error` is a job state, never an evidentiary verdict. `stale` is a freshness flag, never a verdict.
Supported means supported by submitted evidence, not independently verified. Preserve this wording in UI.
Suggestion statuses: proposed, accepted, rejected, superseded. Review reasons required for overrides.

## Coverage calculation
Expected slots are unique (plan_version, location_id, event_type, start_time, end_time).
An observation counts only after its location/event/time mapping is reviewer-confirmed, source is eligible,
and it has not been excluded or withdrawn. Unmapped or failed extraction contributes zero.
received_slots = distinct applicable slots with at least one eligible confirmed observation.
coverage = received_slots / applicable_expected_slots. If denominator is zero display N/A, not 100%.
not_applicable requires coordinator/admin reason and a new plan version. Never remove missing slots silently.
Report coverage and adjudicated-claim counts separately; "covered" does not mean verified or conflict-free.
Location coverage and slot coverage are different measures; always label the denominator.

## Independence and contradictions
Exact duplicate upload: same SHA-256 bytes within project; record a receipt pointing to the existing blob,
not a second independent source. Never expose matches in other projects.
Similar wording: possible related report, no proof of common origin. Shared-origin grouping needs review.
Two different named accounts do not guarantee independence; independence may remain unknown.
Contradiction requires compatible entity, event, scope and overlapping relevant time. "Queue was short at
09:00" and "Queue was long at 12:00" are not contradictions. Timezone defaults per project, never guessed.
Event-time and report-submission time are distinct. A late upload can describe an early event.

## Conclusion rules
Split conclusions into atomic claims. Do not let one supported clause certify the whole paragraph.
For universal scope, compare every applicable slot to the conclusion scope. Any missing required slot
blocks supported. If explicit contrary evidence exists return mixed or contradicted as appropriate and
also show gaps. "All 40" cannot be supported by 28 observed locations. Numerical claims use code.
For existential claims, one admissible matching observation can provide support within evidence; unknown
source authenticity remains a limitation. Do not generalise sample observations to all locations.
Freeze evidence revision IDs, plan version, source links, confirmed relationships, exclusions and cutoff
at assessment creation. New material marks affected assessments stale; human decisions remain visible.

## Corrections and deletion
Create a new source-text revision for OCR corrections; preserve original separately under retention policy.
Changes invalidate downstream suggestions using that revision. A deleted/withdrawn source cannot be used
in a new export. Mark old snapshots invalidated and revoke generated download URLs. External downloaded
copies cannot be recalled; display that limitation. Preserve only non-sensitive audit tombstones when lawful.
