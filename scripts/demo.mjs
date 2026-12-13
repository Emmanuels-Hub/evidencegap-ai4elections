// One command for a reviewer: starts the local emulators and the web app, seeds the demo users and the synthetic 40-location
// scenario, then keeps running. Everything is local: demo project, emulators, synthetic data, mock AI unless you opt in to live.
// Usage: npm run demo        (stop with Ctrl+C)
import { spawn, spawnSync } from "node:child_process";

const win = process.platform === "win32";
const env = { ...process.env, FUNCTIONS_DISCOVERY_TIMEOUT: process.env.FUNCTIONS_DISCOVERY_TIMEOUT ?? "60" };
const stack = spawn("node", ["scripts/dev.mjs"], { stdio: "inherit", env, detached: !win });
let stopping = false;
const stop = () => {
  if (stopping) return; stopping = true;
  try { if (win) spawnSync("taskkill", ["/pid", String(stack.pid), "/T", "/F"], { stdio: "ignore" }); else process.kill(-stack.pid, "SIGTERM"); } catch { /* already gone */ }
};
process.on("SIGINT", () => { stop(); process.exit(0); });
process.on("exit", stop);
stack.on("exit", (c) => { if (!stopping) { console.error(`The local stack stopped (code ${c}).`); process.exit(c ?? 1); } });

const up = async (url) => { try { return (await fetch(url)).ok; } catch { return false; } };
for (let i = 0; i < 180; i++) {
  if ((await up("http://localhost:5173/")) && (await up("http://localhost:5173/api/v1/health/live")) && (await up("http://127.0.0.1:4000/"))) break;
  await new Promise((r) => setTimeout(r, 2000));
  if (i === 179) { console.error("Timed out waiting for the local stack. Is Java installed and are ports 5173, 5001, 8080, 9099 and 4000 free?"); stop(); process.exit(1); }
}
await new Promise((r) => setTimeout(r, 8000)); // let the Functions emulator finish loading

const emu = { ...env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" };
for (const script of ["scripts/seed-demo.mjs", "scripts/load-scenario.mjs"]) {
  const r = spawnSync("node", [script], { stdio: "inherit", env: emu });
  if (r.status !== 0) { console.error(`${script} failed (code ${r.status}).`); stop(); process.exit(r.status ?? 1); }
}
const mode = await fetch("http://localhost:5173/api/v1/health/live").then((r) => r.json()).catch(() => ({}));
console.log(`
EvidenceGap is running.
  App:            http://localhost:5173/
  Emulator UI:    http://127.0.0.1:4000/
  AI provider:    ${mode.providerMode ?? "unknown"} (${mode.providerMode === "mock" ? "simple fixed rules, free; set PROVIDER_MODE=live and a key in apps/functions/.env.local for a real model" : "real model calls cost money"})
  Data:           synthetic only
Sign in with a demo account (password demo-password-123, works only in the emulator):
  reviewer@demo.test   reviews claims and exports
  admin@demo.test      plan, members, deletion
  contributor@demo.test  submits reports
Press Ctrl+C to stop.`);
await new Promise(() => undefined);
