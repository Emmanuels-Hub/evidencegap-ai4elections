// Runs inside `firebase emulators:exec`: the emulator environment variables are already set.
import { spawn, spawnSync } from "node:child_process";

const sh = (cmd, args) => spawnSync(cmd, args, { stdio: "inherit", shell: true, env: process.env });
const ok = (r, what) => { if (r.status !== 0) { console.error(`${what} failed`); process.exit(r.status ?? 1); } };

ok(sh("node", ["scripts/seed-demo.mjs"]), "seed-demo");
ok(sh("node", ["scripts/load-scenario.mjs"]), "load-scenario");

const win = process.platform === "win32";
// On POSIX the dev server gets its own process group so the whole tree (npm -> node -> vite) can be killed; Windows uses taskkill /T.
const vite = spawn("npm", ["run", "dev", "-w", "@evidencegap/web"], { stdio: "inherit", shell: true, env: process.env, detached: !win });
const stop = () => {
  try {
    if (win) spawnSync("taskkill", ["/pid", String(vite.pid), "/T", "/F"], { shell: true, stdio: "ignore" });
    else process.kill(-vite.pid, "SIGTERM");
  } catch { /* best effort */ }
  try { vite.kill(); } catch { /* already gone */ }
};
process.on("exit", stop);

let up = false;
for (let i = 0; i < 60 && !up; i++) {
  try { up = (await fetch("http://localhost:5173/")).ok; } catch { /* not yet */ }
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
if (!up) { console.error("Vite did not start"); stop(); process.exit(1); }

const t = sh("npx", ["vitest", "run", "--project", "e2e"]);
stop();
process.exit(t.status ?? 1);
