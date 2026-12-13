# Data protection statement (NDPA 2023)

Written 2026-11-28 to meet the hackathon's data-protection rule (participant rules, rule 7.2). It describes what the prototype does and what the team proposes. **It is not legal advice and has not been reviewed by a lawyer.** In this prototype all data is synthetic, so no real person's data is processed; this statement applies to any future use with real data, which would need the approvals in section 7.

## 1. What data exists
| Data | Why | Who can see it |
|---|---|---|
| Report text and files | The evidence being reviewed | Members of the project, by role (contributors see only their own) |
| Source label (a made-up name the reporter chooses) | Lets reports be grouped without a real name | Analysts, reviewers and admins |
| Member email and role | Sign-in and access | Admins |
| Decisions, reasons, problem reports | Accountability | Reviewers and admins; a person sees their own problem reports |
| Audit events (who did what, when) | Accountability | Reviewers and admins; they never contain report text |
No voter register, biometric data, national ID or precise location is collected. Reporters are not asked for a real name.

## 2. Lawful basis and purpose
For a real deployment the lawful basis, and who is the data controller and who the processor, must be decided in writing with the partner organisation before any real data is used. The prototype's purpose is limited to reviewing election-observation reports; it must not be used for profiling people or for anything else.

## 3. Minimisation
Made-up labels instead of names; no filenames stored; no GPS; area figures hide groups smaller than five; phone numbers and emails are replaced by placeholders before text goes to an outside AI service (names cannot be removed reliably and still reach it); the service sees only report text, never member emails or labels.

## 4. Storage, access and security
Everything is behind sign-in; every request checks the organisation and the project; people see only what their role allows; the browser never writes to the database; secrets (such as an AI key) stay on the server; originals are kept privately with a checksum. Dependency advisories are triaged in `docs/SECURITY_AUDIT.md`. No independent security review has happened.

## 5. Outside processors
The default AI is a built-in rule engine and sends nothing out. If switched to the live provider (OpenAI, or an Azure-hosted model if the organisers require it), report text (with phone numbers and emails removed) is sent to that provider; token counts and timing are logged, never text. Only synthetic data may be used until a processing agreement exists with the provider.

## 6. Retention, deletion and people's rights
- **Deletion:** an admin can permanently delete any report. The original, its text, claims, suggestions, relationships and the words of problem reports about it are removed; quotes copied into assessments and exports are removed; a minimal record (ids, checksum, times, reason) stays so a restored backup cannot bring it back. Downloaded exports cannot be recalled.
- **Correction:** a corrected text is a new version; the earlier version is kept for the audit trail unless the report is deleted.
- **Access:** an admin can show a person the reports they sent. No self-service download exists yet.
- **Proposed retention for a pilot** (to be decided by the owner and partner, not implemented as an automatic rule): reports and derived data kept only while the review is open and at most 12 months after, then deleted; audit events kept 24 months; problem reports kept 12 months after closing. Today nothing is deleted automatically.

## 7. Before any real data
Written lawful basis and controller/processor roles; a data protection impact assessment; legal review under NDPA 2023 and electoral law; an agreement with each AI provider; the partner's written authorisation; an independent security review; a decision on the retention periods above; a way to answer access requests.
