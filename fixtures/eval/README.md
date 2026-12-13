# Evaluation dataset (synthetic, single-author)

Everything here is fictional. No real report, person or election is represented. The cases exist to measure the
current MOCK provider and the deterministic rules; they say nothing about a live language model.

## Honest provenance
- Written by the build agent (an AI) in one pass from the label rules below, then run. **There was no second labeller,
  so there is no disagreement rate and the labels are NOT independently verified.** A human reviewer should read the
  labels before any number from this set is quoted outside the project.
- 130 cases: 30 extraction, 30 relationship, 60 conclusion (40 ordinary + 20 adversarial or edge) and 10 deterministic
  coverage cases. The documented target is 120 independently labelled cases (docs/EVALUATION.md); this set is the same
  size but not independent, and the sample is far too small for confidence intervals to be meaningful.
- Splits are by scenario *family*, not by case, so paraphrases of one scenario never straddle dev and holdout. The holdout
  is about 20-27% of each file. It is **not blind**: the author wrote it and read the first run's results. Any code change
  made after that first run is listed in STATUS.md, so the holdout figures must be read as "measured, then partly fixed".
- Cases are synthetic templates and short hand-written variants. They share vocabulary with the mock's grammar on
  purpose (to exercise it) and on purpose include phrasings it cannot read (to measure what it misses).
- Gold labels are never passed to the system under test; the runner strips them and asserts it did.

## Label rules (from docs/DOMAIN.md)
**Conclusion labels.** supported: relevant confirmed evidence supports the claim in its stated scope and nothing
confirmed opposes or conflicts. contradicted: confirmed evidence supports an incompatible proposition and none supports
the claim. mixed: both exist (a slot with an unresolved contradiction counts as both). insufficient: the evidence does not
cover the scope, or no checkable scope can be read from the claim. out_of_scope: the claim is about validity, fraud,
results, winners or identities. Missing reports are unknown, never opposition. A universal claim ("all", "every", a listed
set) is supported only if EVERY slot in scope is cleanly supported. A stated number must equal the plan's applicable count.
An existential claim ("at least one") is supported by one clean supporting slot. "On time" needs an explicit standard in
the scope; without one the claim cannot be checked. A time the report does not tie to a stated zone is never guessed.

**Critical cases** are universal-scope claims whose correct label is not "supported". A system label of "supported" for any
of them is a critical failure and blocks release.

**Relationship labels.** possible_contradiction: two confirmed claims from different evidence about the same location and
the same one-time event (opening or closing), both inside the same expected window, more than 15 minutes apart. corroborates:
same, within 15 minutes and differently worded (agreement, not independence). possible_duplicate: near-identical wording in
different uploads at a compatible location. shared_origin: clearly similar but not identical wording (a review signal only).
none: everything else, including different locations, different windows, state-like events (a queue at 09:00 vs 12:00),
unconfirmed claims, and two claims from the same evidence.

**Extraction.** A gold claim is one sentence that states an observation (a sentence saying an event happened is a claim even when it states no time; its time is then null). Event types are limited to the plan vocabulary, `opening` and `closing`; other events get a null event type. Fields are filled only when the sentence states
them; an event time needs a stated zone (WAT = UTC+1) and a date, otherwise it is null. Sentences with numbers that are not
observations (weather, counts of people) are NOT gold claims, so extracting them is an over-extraction.

**Coverage.** Expected values were worked out by hand: distinct applicable slots with at least one observation whose
location and event match and whose time is in [start, end).

## Files
`extraction.json`, `relationships.json`, `conclusions.json`, `coverage.json`. Case shapes are validated by the runner.
Observation notation in conclusion and coverage cases: `[from, to, "HH:MM"]` means PU-from to PU-to each have one confirmed
opening observation at that time on 2026-12-01 (+01:00). The standard plan has 40 opening slots, PU-001 to PU-040,
08:00-12:00.
