// End-to-end browser test runner (npm run e2e).
// Builds the functions bundle, starts the Firebase emulators (Auth, Firestore, Functions, Storage) for the duration of the run,
// seeds the SYNTHETIC demo users and the 40-location scenario through the real API, starts the Vite dev server, then runs
// the Playwright tests in tests/e2e against the installed Chrome. Everything is local; no cloud project is touched.
import { spawnSync } from "node:child_process";

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: "inherit", shell: true, ...opts });

const build = run("npm", ["run", "build", "-w", "@evidencegap/functions"]);
if (build.status !== 0) process.exit(build.status ?? 1);

const r = run("npx", [
  "firebase", "emulators:exec", "--only", "auth,firestore,functions,storage", "--project", "demo-evidencegap",
  '"node scripts/e2e-run.mjs"',
]);
process.exit(r.status ?? 1);
