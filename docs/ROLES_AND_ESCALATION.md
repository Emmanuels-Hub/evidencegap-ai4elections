# Human roles, errors, complaints and harm: who does what

Written 2026-11-28 to meet the hackathon rule that teams name the human roles responsible for reviewing outputs, managing errors, responding to complaints and addressing potential harms (participant rules, rule 7.6). It describes how the prototype is built to work and what the team commits to; it has not been tested with real users or reviewed by a lawyer. **Names and contact details in the table below must be filled in by the team before submission.**

## Who can do what in the software
| Role | Can | Cannot |
|---|---|---|
| Contributor (observer) | Send reports under a made-up label; see their own reports and tasks; report a problem and read the answer | See other people's reports, claims or results |
| Analyst | Read coverage, claims and triage suggestions; draft and check conclusions; create tasks; report a problem | Confirm or reject anything; export; change the plan |
| Reviewer | Confirm, change or reject claims and triage suggestions; record decisions on assessments; export; **answer problem reports** | Change the plan or members; delete evidence |
| Admin | Everything a reviewer can, plus the coverage plan, members, and permanent deletion | (cannot remove the last admin) |

The software never decides by itself. Every suggestion from a computer waits for a person; every person's decision is saved as a new, dated revision with a reason where one is needed, and nothing is overwritten.

## The team
| Name | Role in the project |
|---|---|
| Emmanuel Audu | Software engineer |
| Daniel Audu | Research and system architect |

The two team members share the responsibilities below. Each row names both; they decide between themselves who takes a given case, and the person who takes it records that in the audit trail by acting under their own account.

## Named people
| Responsibility | Role in the software | Named people (contact: through the project repository until a team address is published) |
|---|---|---|
| Reviews AI suggestions and decides | Reviewer | Emmanuel Audu and Daniel Audu |
| Answers problem reports (the complaints owner) | Reviewer | Emmanuel Audu and Daniel Audu |
| Manages members, plan and deletion | Admin | Emmanuel Audu and Daniel Audu |
| Data protection contact (access, correction, deletion requests) | Admin | Emmanuel Audu and Daniel Audu |
| Security contact (vulnerabilities, suspected misuse) | Admin | Emmanuel Audu and Daniel Audu |
| Legal and electoral-law questions | Outside the software (project owner) | Emmanuel Audu and Daniel Audu |

## Errors
- A person who thinks a result is wrong uses **Report a problem** (in the menu footer). It goes to the reviewer role, shows as "Waiting for a reviewer", and the person can see when it is answered.
- A reviewer takes the report ("I will look at this"), then closes it as answered or as no action needed. **A reason is required to close**, the closing is saved, and the person who sent it sees the reason. A closed report never changes again.
- If a result was wrong, the fix is a new decision: the reviewer changes or rejects the suggestion (with a reason), or a new assessment is run. Earlier decisions stay on record.
- The audit trail records that a report was filed and how it was handled. It never contains the words of the report.

## Complaints and harm
| Situation | What happens | Who |
|---|---|---|
| A result is wrong or misleading | Problem report; reviewer re-checks the evidence and records the outcome | Reviewer |
| A report names a person or shows a phone number or email | The software warns on the triage item and asks for an explicit acknowledgement before any export. If the observer or the person named asks, the admin permanently deletes the report; copies in assessments and exports are removed and only a minimal record stays | Reviewer, then admin |
| An export was already downloaded | It cannot be recalled. The export file says so. The team contacts whoever received it | Admin |
| A translation is wrong or unclear | Problem report of kind "translation"; fixed text is recorded; until a native speaker reviews a language it is labelled a draft | Reviewer, project owner |
| Suspected misuse or a security problem | Contact the named security person; revoke the member immediately (access ends at once) | Admin |

**Proposed response targets** (a commitment to aim for, not something measured): privacy or harm reports looked at the same working day; other problem reports answered within three working days.

## Escalation
1. The reviewer cannot decide: ask another reviewer, then the admin.
2. Possible harm to a person or a legal question: the admin acts first (hide or delete), then asks the project owner for legal advice.
3. Anything involving a real election authority or restricted data: stop. This prototype must never touch live systems; nothing here authorises that.
