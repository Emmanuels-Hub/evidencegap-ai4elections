# Human review checklist (things automation here cannot certify)

Everything in this repository was written and checked by one automated assistant against synthetic, hand-written data.
The items below need people. Do not mark any of them done on a person's behalf.

## 1. Second labeller for fixtures and the eval set (`fixtures/eval/*`, `docs/EVAL_REPORT.md`)
- [ ] A person who did not write the cases labels a sample (suggest 30 of the 130) without seeing expected outputs.
- [ ] Record agreement per category (extraction, relationships, conclusions, coverage) and resolve disagreements.
- [ ] Check the dev/holdout split is by scenario family and that no holdout case was used to tune the mock provider.
- [ ] Confirm every case is fictional and none reproduces a real report, person, place or election.

## 2. Domain review (election-observation practitioner)
- [ ] Wording of conclusions never implies validity, fraud, identity or an official winner (`docs/DOMAIN.md`).
- [ ] "Unknown / not reported" is never worded as misconduct; "similar wording" is shown as a review signal only.
- [ ] Denominator labels in coverage and exports are understandable to a non-technical reviewer.

## 3. Accessibility
- [ ] Screen-reader pass (NVDA or JAWS on Windows, VoiceOver on macOS) of: evidence list/detail, claim review, coverage, tasks,
      conclusion checker, exports, members, deletions (typed confirmation).
- [ ] Keyboard-only pass: all actions reachable, focus visible, focus not stolen by polling refreshes.
- [ ] 200% zoom and 320px width. Automated axe-core checks in `npm run e2e` do not replace this.

## 4. Security and privacy
- [ ] Independent review of tenant isolation (org AND project) and of the purge/ledger design.
- [ ] Decision on retention periods and who may export the deletion ledger.
- [ ] Penetration test or equivalent before any real data; none has been done.
- [ ] Review `docs/SECURITY_AUDIT.md` follow-ups.

## 5. Before any non-demo use (owner decisions)
- [ ] Real provider, keys and data processing terms; evaluation of the real provider against the eval gates.
- [ ] Legal/data-access basis for any real evidence.
- [ ] Production Firebase project, budget alerts, deployment approval (`docs/DEPLOYMENT.md`). Nothing has been deployed.
