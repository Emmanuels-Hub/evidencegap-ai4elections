# Submission checklist (organiser requirements for 13 Dec 2026)

Status as of 2026-12-13. "Needs you" means something only the team can do.
**Azure demo URL (2026-12-15): https://evidencegap-aggsecg5bfadhsbk.southafricanorth-01.azurewebsites.net** (web app on Azure App Service, backend on Firebase). Firebase URL: https://evidencegap-pilot-7k2.web.app. Both show the same data.

**Hosted demo data loaded 2026-12-13:** 40-place plan, 28 synthetic reports, claims confirmed; coverage 28 of 40.

**Deadline (organisers, 9 Dec): Monday 14 December 2026, 12:00 noon. What to submit (10 Dec): the deployment URL plus the project repository URL. The submission link or form had not been published as of 13 Dec; watch the organisers' announcements.**


| Requirement | Status |
|---|---|
| Working prototype that runs from the README | **Done locally.** `npm install`, then `npm run demo` (needs Node 22+, Java 21+, Chrome for the browser tests). Not yet run by a person outside this machine. |
| Repository URL | **Organisers clarified (27 Nov and 3 Dec): a fork is not required; each team submits its own repository.** Visibility is to follow the official submission guidelines (not yet published on 13 Dec). **Ours (public): https://github.com/Emmanuels-Hub/evidencegap-ai4elections** |
| Open licence chosen by the team | **Done:** `LICENSE`, MIT for code and CC BY 4.0 for documentation and data, matching the organisers' template. |
| Problem statement (1 page) | Done: `submission/PROBLEM_STATEMENT.md` |
| Methodology | Done: `submission/METHODOLOGY.md` |
| Evidence: metrics, test sets, screenshots, failure cases | Done: `submission/EVIDENCE.md`, `submission/screenshots/`, `docs/TRIAGE_EVAL.md`, `docs/LANGUAGE_EVAL.md` |
| Model / System Card | Done: `submission/MODEL_CARD.md` |
| Responsible-AI roles, complaints and data protection (participant rules 7.2 and 7.6) | Written: `docs/ROLES_AND_ESCALATION.md` (team names filled in: Emmanuel Audu and Daniel Audu; **still needs a contact address**) and `docs/DATA_PROTECTION_STATEMENT.md` (**needs you** to get it reviewed by someone qualified) |
| One-page summary for non-engineer judges | Done: `submission/JUDGE_SUMMARY.md` |
| Safety and Limitations (signed) | Written: `submission/SAFETY_AND_LIMITATIONS.md`. **Needs you** to sign. |
| Data Sheet | Done: `submission/DATASHEET.md` |
| Demo video, 3 minutes max | **Recorded, with voice:** `submission/video/evidencegap-user-journey-narrated.webm` (2:58, 1280x800, captions plus a spoken narration from the built-in Windows voice, made offline). Observer sends a report; reviewer checks coverage and a report, confirms an AI suggestion, tests three statements (supported, not supported, refused as out of scope); languages; report a problem; limits. Local demo, synthetic data, mock AI. To rebuild: reset local data, run `node scripts/record-journey.mjs`, then `scripts/make-narration.ps1`, record again so captions follow the voice timing, then `node scripts/mux-narration.mjs` and `node scripts/verify-narration.mjs`. Videos are not in git: upload them. |
| Disclose AI-tool assistance | Done in the Safety statement and System Card: built with Claude Code; optional live provider is OpenAI. Repeat it in the repository README. |
| Hosted demo link | **Deployed 2026-12-13:** https://evidencegap-pilot-7k2.web.app (Firebase Hosting + Cloud Functions, us-central1, mock AI (switched from live `gpt-5.4-nano` to avoid cost; live is one setting away, key kept in Secret Manager), synthetic data). Health check verified (`providerMode: live`, `synthetic: true`); unsigned API calls are refused (401). Demo accounts exist (password in the git-ignored `.env.demo`). **The live site has no data yet:** the owner chose not to grant the permission the bulk loader needs; load it by hand with `submission/manual-load/plan.csv` (Plan screen) and `submission/manual-load/reports.md` (Evidence screen). **Not yet verified:** a signed-in walkthrough and a live-AI call on the hosted site. No Azure: the team received no Azure credits. |
| Architecture document naming each service and its role (organisers' request for Azure usage) | Done: `submission/ARCHITECTURE.md`, `submission/architecture.svg`. It says honestly which Azure options are built, tested or only described. |

| Recorded voice for interface sentences (optional) | Pipeline built for English and Pidgin with Azure AI Speech (`docs/SPEECH_OPTIONS.md`); **needs you**: reviewer approvals in `fixtures/speech/approved.json`, an Azure Speech key and region. Hausa, Yorùbá, Igbo have no Azure voice; device voices only for now. |

## Before you publish
- Rotate the OpenAI key that was pasted into the chat. The key lives only in `apps/functions/.env.local`, which is git-ignored.
- Search for secrets: `.env.local` must not be in the repository. `.env.example` is safe.
- Decide whether to keep `fixtures/hackathon/` (organiser data, CC BY 4.0) in your repository.
- Translators: send `apps/web/src/i18n/*.ts` to native speakers; when one signs off a language, record the name and date in `REVIEW_STATUS` (`apps/web/src/i18n/core.ts`).
