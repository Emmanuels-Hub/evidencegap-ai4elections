# Problem statement: EvidenceGap (Track 5, Election Observation and Citizen Accountability)

**Brief:** Track 5, mainly 5C (evidence hygiene), with parts of 5B (incident triage) and 5E (people can see their report was received).

**User:** an election-observation coordinator or reviewer who receives many short reports from observers and has to say what the reports actually support, what is missing, and what to check next. A second user is the observer, who needs a simple way to send a report without giving their name.

**The pain:** reports arrive as free text. Three things go wrong. (1) A summary says "all polling units opened on time" when reports exist for only some of them, and nobody can see the gap. (2) A report that never arrived is read as "nothing happened" or, worse, as proof something was wrong. (3) Sharing a report can expose the observer, or publish an unverified accusation about a named person.

**What EvidenceGap does about it**
- Every report is kept exactly as sent, with a hash, and never silently changed. Corrections make a new version.
- Coverage is always counted against an explicit list of the places and times that were expected (for example "28 of 40"). A missing report is shown as unknown, never as a problem.
- A computer proposes claims (where, what, when) and a triage category and severity. A person confirms, changes or rejects each one. Nothing counts until a person decides, and every decision is kept.
- A conclusion such as "all 40 units opened at 08:30" is tested against the confirmed evidence and shows which reports support it. A claim about validity, fairness or fraud is refused as out of scope.
- Reporter safety: a made-up label instead of a name, no precise location, text never leaves the server with phone numbers or emails in it, permanent deletion that also removes copies, and a warning before anything that appears to name a person is exported.
- Plain language and five languages (English, Nigerian Pidgin, Hausa, Yorùbá, Igbo; the four Nigerian languages are AI-drafted and not yet reviewed by native speakers), a help tip on every technical word, and drafts that survive going offline.

**What it deliberately does not do:** declare results, say an election was valid or fraudulent, identify anyone, decide eligibility, or act on a report by itself.

**Honest limits:** prototype on synthetic data; the default AI is a simple fixed-rule mock and the live model has been tried only on small synthetic samples; translations are drafts; no independent security review or user testing has happened. See `submission/SAFETY_AND_LIMITATIONS.md`.
