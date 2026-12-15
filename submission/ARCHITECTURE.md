# Architecture: what runs where, and what each service does

Written 2026-12-01. The organisers say judges will ask which Azure services are used and what each does, and that the final technical requirements will come in official guidelines that had not been published when this was written. This page therefore states plainly **what exists, what is tested, and what is only an option**. Diagram: `submission/architecture.svg`.

## What exists today (tested locally)
| Part | Technology | Role | Where it runs now |
|---|---|---|---|
| Web app | React, Vite, Tailwind | Screens for observers, analysts, reviewers and admins; five languages; offline drafts | Local dev server (production build is static files) |
| API | Cloud Functions for Firebase (one HTTP function, `api`) | Every read and write; checks role, organisation and project on each call; the browser never touches the database | Firebase emulators |
| Background jobs | A Firestore-triggered function (`dispatchJob`) and an outbox table | Text reading, claim and triage suggestions, relationship analysis, conclusion checks, exports, permanent deletion | Firebase emulators |
| Data | Cloud Firestore | All records, immutable revisions, audit trail | Firestore emulator |
| Files | Cloud Storage | Original reports (private, checksummed), exports | Storage emulator |
| Sign-in | Firebase Authentication | Email and password; roles are stored per project on the server | Auth emulator |
| AI | One interface, three implementations | **Mock** (default, free, fixed rules); **OpenAI** (live, optional); **Azure OpenAI** (live, optional, same code path, guarded: the key is only ever sent to an https `*.openai.azure.com` or `*.cognitiveservices.azure.com` host) | Mock by default |

**Update 2026-12-15 (Azure):** the web app is also hosted on **Azure App Service** (Linux, Free F1, South Africa North) in the team's resource group `rg-ai4elections-team-EvidenceGap`, at https://evidencegap-aggsecg5bfadhsbk.southafricanorth-01.azurewebsites.net. It serves the static build and forwards `/api/*` to the Firebase backend. Data, sign-in, background jobs and the AI provider are still on Firebase; no Azure AI service is used yet (Azure OpenAI is built but needs a resource request to the organisers). Source: `deploy/azure/`.

**Update 2026-12-13:** deployed on Firebase project `evidencegap-pilot-7k2` (Blaze plan, us-central1): Hosting, the `api` and `dispatchJob` functions, Firestore, Storage and Auth, first with the live OpenAI provider (`gpt-5.4-nano`), then switched to the labelled mock AI the same day to avoid cost and synthetic data only. Azure was not used: no Azure access was provided in time. Full technical documentation: `submission/TECHNICAL_DOCUMENTATION.md`.

## Azure: the honest position
| Option | What it means | Status |
|---|---|---|
| A. Azure OpenAI as the AI service | Set three environment values and the same adapter calls an Azure OpenAI deployment instead of OpenAI. Evidence text (with phone numbers and emails removed) goes to Azure; token counts and timing are logged, never text | **Built and unit-tested with a fake Azure server; never run against a real Azure resource** (no access yet) |
| B. Static web app on Azure | The production build is plain static files and could be hosted on Azure Static Web Apps. The API would need to allow that origin (today it relies on same-origin routing and refuses cross-origin calls) | Not built |
| C. API and jobs on Azure | Move the API to Azure Functions or Container Apps, jobs to a queue, data to Cosmos DB or PostgreSQL, files to Blob Storage, sign-in to Microsoft Entra | Not built. The code keeps storage behind small interfaces (`DocStore`, `BlobStore`), which is what makes this possible, but it is days of work and would need re-running every test |
| D. Azure AI Speech for recorded interface audio | Build-time script records approved fixed interface sentences with the Nigerian English voice (English and Pidgin-approximate only; Azure has no Hausa, Yorùbá or Igbo voice). Never called at runtime, never given report text | **Built and unit-tested with a fake server; never run against real Azure; nothing recorded** |
Which option satisfies the organisers' requirement is **unknown until the official technical guidelines are published**. The team needs to read them, and every team member needs to have filled the organisers' finalist form to receive Azure credits.

## Data flow for one report
1. The observer's browser sends the text to the API with a sign-in token and a retry key.
2. The API checks role and project, stores the original privately with a checksum, and queues a job.
3. A background job reads the text and asks the AI interface for claim and triage **suggestions**; invalid output is refused and nothing is stored.
4. A reviewer confirms, changes or rejects each suggestion; every decision is a new saved revision.
5. Coverage, the state map and conclusion checks are computed by code from confirmed decisions only.

## Where safeguards sit
Role and project checks: API. Phone and email removal before any outside AI call: AI adapter. Keys: server environment only, never the browser or the repository. Audit trail without report text: API. Permanent deletion with a minimal restore record: background job. Small-count hiding: coverage and triage code, not the screen.

## Region and cost (decisions for the owner)
Cloud Functions default to a US region; users are in Nigeria, so a nearer region (for example Europe or South Africa on Azure) would reduce delay. Firebase functions and storage need the Blaze plan (billing). Set a budget alert before deploying; usage for a demo should be small, but nothing here has been measured on a real project.
