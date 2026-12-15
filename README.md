# EvidenceGap

**Source-traceable election evidence review, with people in charge.** Built for the #AI4Elections Hackathon, Track 5 (Election Observation and Citizen Accountability). Prototype on synthetic data. **Not approved for operational electoral deployment.**

EvidenceGap shows what submitted reports actually support, what is missing, and what a reviewer should check next. It never says an election was valid, fair or fraudulent, never identifies anyone, and never acts on a report by itself.

- **Evidence stays honest:** every report is kept exactly as sent with a hash; corrections make a new version; quotes always point at exact characters.
- **Gaps are visible:** coverage is counted against an explicit plan ("28 of 40"). A missing report is *unknown*, never proof of misconduct.
- **AI proposes, people decide:** claims, triage category and severity, and conclusion checks are suggestions until a person confirms them; decisions are kept, never overwritten.
- **Safer for reporters:** made-up labels instead of names, phone numbers and emails removed before text reaches any outside AI, a warning before text that seems to name a person can be exported, permanent deletion that also removes copies.
- **Understandable to everyone:** plain-language help on every technical word, a first-run guide, larger text, a Listen button that reads screens aloud with voices already on the device (nothing is sent anywhere), drafts that survive going offline, and an interface in English, Nigerian Pidgin, Hausa, Yorùbá and Igbo. **The four Nigerian-language translations are AI-written drafts that no native speaker has checked yet; the app says so on screen.**

## Run it (one command)
Needs Node 22+ and Java 21+ (for the Firebase emulators). Nothing is deployed; no cloud account is needed.
```bash
npm install
npm run demo
```
Then open http://localhost:5173/ and sign in (password `demo-password-123`, emulator only) as `reviewer@demo.test`, `admin@demo.test` or `contributor@demo.test`. The demo loads a fictional 40-location scenario. The AI is a free fixed-rule **mock** by default and the screen says so. A real model is opt-in: copy `apps/functions/.env.example` to `apps/functions/.env.local`, set `PROVIDER_MODE=live` and your own key (live calls cost money; synthetic data only).

## Hackathon submission pack
[Technical documentation](submission/TECHNICAL_DOCUMENTATION.md) · [Problem statement](submission/PROBLEM_STATEMENT.md) · [Methodology](submission/METHODOLOGY.md) · [Evidence and its limits](submission/EVIDENCE.md) · [System card](submission/MODEL_CARD.md) · [Safety and limitations](submission/SAFETY_AND_LIMITATIONS.md) · [Data sheet](submission/DATASHEET.md) · [Read-aloud options](docs/SPEECH_OPTIONS.md) · [Architecture](submission/ARCHITECTURE.md) · [Judge summary](submission/JUDGE_SUMMARY.md) · [Roles and escalation](docs/ROLES_AND_ESCALATION.md) · [Data protection](docs/DATA_PROTECTION_STATEMENT.md) · [Demo video script](submission/DEMO_VIDEO_SCRIPT.md) · [Checklist](submission/SUBMISSION_CHECKLIST.md) · screenshots in `submission/screenshots/`.

**AI-tool disclosure:** this project was built with Claude Code (Anthropic). The optional live provider uses OpenAI.

### Submission summary (hackathon README template)
- **Problem:** election observers and reviewers need to know what submitted reports actually support, and what is missing, before anyone states something in public. Track 5, Election Observation and Citizen Accountability. See the [problem statement](submission/PROBLEM_STATEMENT.md).
- **What it does (and does not do):** structured reports stored exactly as written; AI-suggested claims and triage that a person confirms; coverage against an explicit plan ("missing" means unknown); statements checked against a frozen snapshot of confirmed evidence. It never decides winners, validity, fraud or identities.
- **Repository:** https://github.com/Emmanuels-Hub/evidencegap-ai4elections
- **Demo (Azure):** https://evidencegap-aggsecg5bfadhsbk.southafricanorth-01.azurewebsites.net (web app on Microsoft Azure App Service, South Africa North, in the organisers' Azure environment; it forwards API calls to the Firebase backend).
- **Demo (Firebase, same app):** hosted at https://evidencegap-pilot-7k2.web.app (synthetic data; mock AI, labelled on screen; the live OpenAI provider is built and switchable; accounts on request from the team). A narrated 3-minute user-journey video is uploaded with the submission. The local one-command demo is below.
- **Data:** synthetic only. Project-made scenario and evaluation cases plus the organisers' starter `incident_reports_synthetic.csv` and `polling_units_synthetic.csv` ([data sheet](submission/DATASHEET.md)).
- **Results:** see [evidence and its limits](submission/EVIDENCE.md), including failure cases.
- **Accessibility and languages:** English, Nigerian Pidgin, Hausa, Yorùbá and Igbo screens (drafts, not yet checked by native speakers), plain-language help, a Listen button, keyboard and axe checks.
- **Team and contributions:** Emmanuel Audu (software engineer) and Daniel Audu (research and system architect). Responsibilities for review, complaints and security are in [roles and escalation](docs/ROLES_AND_ESCALATION.md). Built with Claude Code (Anthropic).
- **Licence and acknowledgements:** MIT for code, CC BY 4.0 for documentation and data ([LICENSE](LICENSE)). Starter data © Rise Networks, CC BY 4.0.

## What is and is not done
Done and tested locally: everything above. Not done: native-speaker review of translations, usability testing with real people, screen-reader testing, independent security review, production deployment (the hosted site is a demo). See [STATUS.md](STATUS.md) for the exact state and [ROADMAP.md](ROADMAP.md).

---

## Developer notes (checks, scripts, reading order)
Requires Node 22+ and Java 21+ (for the Firebase emulators). Everything runs against the `demo-evidencegap`
project in emulators with synthetic data and the labelled MOCK AI provider. `make` is optional; on Windows use npm.
```bash
npm install
npm run dev          # builds functions, starts Auth/Firestore/Functions/Storage/Hosting emulators and Vite (http://localhost:5173)
```
In a second terminal, with the emulators running, seed synthetic users (reviewer/contributor/admin @demo.test):
```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run seed-demo
```
The demo password is printed in `scripts/seed-demo.mjs` and works only in the emulator.
To load the synthetic 40-location scenario through the real API (plan, 28 reports, mock claim proposals, reviewer
confirmation; about a minute) run the same environment variables with `npm run load-scenario`. It should report
28 of 40 (70%). Sign in as `admin@demo.test`, `reviewer@demo.test` or `contributor@demo.test` to see each role.
Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:integration` (needs Java), `npm run build`, and
`npm run e2e` (starts fresh emulators, seeds the synthetic scenario and drives Chrome with Playwright and axe-core;
needs Chrome installed, or set `E2E_BROWSER`).
`npm run eval` runs the evaluation harness against the MOCK provider and writes [docs/EVAL_REPORT.md](docs/EVAL_REPORT.md)
(read its opening box first). `npm run verify-setup` copies the tree to a clean temporary directory and rebuilds and retests
everything there from the lockfile (about 15-25 minutes; writes [docs/CLEAN_SETUP_REPORT.md](docs/CLEAN_SETUP_REPORT.md)).
The five-minute walkthrough is [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md). See [STATUS.md](STATUS.md) for what exists and its limits.

## Authority and reading order
- Product: [PRD](docs/PRD.md), [domain semantics](docs/DOMAIN.md).
- Engineering: [architecture](docs/ARCHITECTURE.md), [data model](docs/DATA_MODEL.md),
  [API contract](docs/API_CONTRACT.md), [AI specification](docs/AI_PIPELINE.md),
  [state machines](docs/STATE_MACHINES.md).
- Interface: [UX specification](design/UX_SPEC.md), [design system](design/DESIGN_SYSTEM.md),
  [tokens](design/tokens.json), clickable prototype and SVG architecture.
- Verification: [acceptance criteria](docs/ACCEPTANCE.md), [evaluation](docs/EVALUATION.md),
  [security](docs/SECURITY.md), [deployment](docs/DEPLOYMENT.md).
- Execution: roadmap, [backlog](docs/BACKLOG.md), [decisions](docs/DECISIONS.md), project skills.

The PRD defines scope; DOMAIN defines semantics; API_CONTRACT and DATA_MODEL define contracts.
The prototype illustrates layout and interactions; its seeded numbers are not product measurements.
If documents conflict, record and resolve the conflict before implementation; do not silently invent behaviour.

## Scope and assumptions
Web-first, desktop review and responsive intake. All-TypeScript Firebase stack (ADR-10): React/Vite frontend;
Cloud Functions backend; Firestore; Firebase Auth; private Cloud Storage; queued jobs; replaceable AI provider.
English first. No live electoral integrations. Blockchain is an optional post-core milestone.
These are design decisions for this pack, not claims about software already built or tested.

## Contents
All specifications are editable Markdown. Schemas and fixtures are JSON. Design assets are editable
HTML/CSS, JSON and SVG. Project-local Claude skills live under `.claude/skills`; they are intended
for the extracted repository and are not installed into any ChatGPT personal skill directory.
The archive also contains a printable consolidated Markdown handbook.

## Completion standard
A feature is complete only with working persistence, permissions, negative cases, accessible states,
and recorded tests. A demo backed entirely by fixture responses is labelled Demo and never reported
as validated AI. Production release is a separate gate from hackathon prototype completion.

See [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md) for checks performed and the browser-verification limitation.
