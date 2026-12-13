# Deploying a hosted demo: runbook

Written 2026-12-01. **Nothing here has been run.** The Firebase project `evidencegap-pilot-7k2` exists, but no billing is set up, nothing is deployed, and the organisers' Azure guidelines had not been published when this was written (see `submission/ARCHITECTURE.md`). A deploy costs money and publishes a web address, so it needs the project owner's explicit go-ahead (project rule: never deploy without owner authorisation).

## Decide first (the owner)
1. **Is a hosted demo wanted at all?** The organisers' rules allow "a demo link or a reproducible setup"; they also say judges will expect teams to demonstrate a deployed solution. If the official Azure guidelines require Azure hosting, deploying to Firebase may not satisfy them; read them first.
2. **Billing.** Cloud Functions need the Blaze plan. Link a billing account to `evidencegap-pilot-7k2` in the Firebase console (not possible from the command line) and **set a budget alert** before anything else.
3. **Public demo accounts.** A hosted demo needs sign-in accounts. They would be synthetic only, with a password you choose and can share with judges. Anyone with that password can read and change the demo data.
4. **AI mode.** Keep `PROVIDER_MODE=mock` (free, no outside calls). Live calls cost money and send text to a provider; if you want them, use synthetic data only and set the key as a function secret (`firebase functions:secrets:set OPENAI_API_KEY`), never in a file that is uploaded.

## Steps (after the owner says yes)
```bash
# 1. Build the web app for the real project (not the emulators)
printf 'VITE_USE_EMULATORS=false\nVITE_FIREBASE_PROJECT_ID=evidencegap-pilot-7k2\nVITE_FIREBASE_API_KEY=<web API key from the Firebase console>\n' > apps/web/.env.production
npm run build

# 2. Safety check (read-only). Do not continue if anything fails.
npm run predeploy -- --project evidencegap-pilot-7k2

# 3. Rules and indexes first, then the API, then the web app
npx firebase deploy --only firestore:rules,firestore:indexes,storage --project evidencegap-pilot-7k2
npx firebase deploy --only functions --project evidencegap-pilot-7k2
npx firebase deploy --only hosting --project evidencegap-pilot-7k2

# 4. Create the synthetic demo accounts (guarded: needs your confirmation and a password you choose)
CONFIRM_SYNTHETIC_DEMO=yes DEMO_PASSWORD='<12+ characters you choose>' node scripts/seed-demo.mjs --hosted --project evidencegap-pilot-7k2
```
Then sign in as `admin@demo.test` and import the coverage plan and a few synthetic reports through the app (the scenario loader works only against the emulators).

## Check after deploying
- `https://<project>.web.app/api/v1/health/live` must show `"providerMode":"mock"` and `"synthetic":true`.
- A contributor cannot read another person's report; an unauthenticated request to the API is refused; the browser console shows no errors.
- The page header sends a report-only content security policy; look at the browser console for blocked items and tighten it only after checking sign-in still works.
- Costs: watch the budget alert for a day.

## Taking it down
`npx firebase hosting:disable --project evidencegap-pilot-7k2`, delete the functions, or unlink billing. The permanent-deletion feature does not apply to project teardown: delete the Firestore data and Storage files in the console if the project is kept.

## Untested, so expect surprises
The Cloud Functions region (defaults to the US), cold-start delay on the first request, Firestore index creation, sign-in from the hosted origin, and the hosted seed script have not been exercised against a real project. The CSP is report-only for this reason.
