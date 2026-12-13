// Read-only safety check to run BEFORE any `firebase deploy`. It changes nothing, calls no network and deploys nothing.
// Usage: npm run predeploy -- [--project <id>] [--allow-live]
// Exit code 1 if anything that must not be shipped is found. It cannot prove a deploy is safe; it catches the mistakes we can think of.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null);
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) { const p = join(dir, f); const s = statSync(p); if (s.isDirectory()) walk(p, out); else if (s.size < 5_000_000) out.push(p); }
  return out;
}

// 1. The target is a real project, never the emulator demo project.
const rc = JSON.parse(read(".firebaserc") ?? "{}");
const project = val("--project") ?? rc.projects?.pilot;
check("a real Firebase project is named", !!project && !/^demo-/.test(project), project ? `target: ${project}` : "pass --project <id> or add a `pilot` alias to .firebaserc");

// 2. The web build exists and was built for a real project, not for the emulators.
const dist = join(root, "apps/web/dist");
check("web build exists (run `npm run build`)", existsSync(join(dist, "index.html")));
const envProd = (read("apps/web/.env.production") ?? "") + "\n" + Object.entries(process.env).filter(([k]) => k.startsWith("VITE_")).map(([k, v]) => `${k}=${v}`).join("\n");
const getEnv = (k) => new RegExp(`^${k}=(.*)$`, "m").exec(envProd)?.[1]?.trim();
check("web build is told not to use the emulators (VITE_USE_EMULATORS=false)", getEnv("VITE_USE_EMULATORS") === "false", "set it in apps/web/.env.production before `npm run build`");
check("web build has a real Firebase project id and API key", !!getEnv("VITE_FIREBASE_PROJECT_ID") && !/^demo-/.test(getEnv("VITE_FIREBASE_PROJECT_ID") ?? "demo-") && !!getEnv("VITE_FIREBASE_API_KEY") && getEnv("VITE_FIREBASE_API_KEY") !== "demo-key");

// 3. No secret in anything that would be uploaded.
const SECRET = [/sk-(proj-)?[A-Za-z0-9_-]{24,}/, /AZURE_OPENAI_API_KEY\s*=\s*[A-Za-z0-9]{16,}/, /OPENAI_API_KEY\s*=\s*sk-/, /-----BEGIN (RSA |EC )?PRIVATE KEY-----/];
const upload = [...walk(dist), ...walk(join(root, "apps/functions/lib"))];
const hits = upload.filter((p) => { const t = readFileSync(p, "utf8"); return SECRET.some((re) => re.test(t)); });
check("no key or secret in the built web app or functions bundle", hits.length === 0, hits.slice(0, 3).join(", "));
const ignore = JSON.parse(read("firebase.json") ?? "{}").functions?.[0]?.ignore ?? [];
check("functions upload ignores local env files (.env.local)", ignore.some((g) => /\.env\.local|\*\.local/.test(g)), 'add "ignore": [".env.local", "*.local", "node_modules", ".git", "firebase-debug.log"] under functions in firebase.json');
const envFiles = ["apps/functions/.env", `apps/functions/.env.${project}`].filter((f) => existsSync(join(root, f)));
const envText = envFiles.map((f) => read(f)).join("\n");

// 4. The deployed backend defaults to the free mock and synthetic mode.
const mode = /^PROVIDER_MODE=(.*)$/m.exec(envText)?.[1]?.trim() ?? "mock";
check("AI provider is mock unless --allow-live was passed", mode === "mock" || flag("--allow-live"), `PROVIDER_MODE=${mode} (live calls cost money and send text to a provider; use synthetic data only)`);
check("synthetic mode is not switched off", !/^SYNTHETIC_MODE=false/m.test(envText), "SYNTHETIC_MODE=false marks the deployment as holding real data: not allowed for the demo");

// 5. Database and storage rules refuse client writes.
const fr = read("infra/firestore.rules") ?? "", sr = read("infra/storage.rules") ?? "";
check("Firestore rules deny every client write", /allow write:\s*if false/.test(fr) && !/allow (write|create|update|delete)[^;]*if true/.test(fr));
check("Storage rules deny every client read and write", /allow read, write:\s*if false/.test(sr) || (/allow read:\s*if false/.test(sr) && /allow write:\s*if false/.test(sr)), "see infra/storage.rules");

// 6. Demo seeding refuses to touch a real project (it is emulator-only by design).
const seed = read("scripts/seed-demo.mjs") ?? "";
check("demo seeding refuses unless emulator-only or explicitly confirmed for a real synthetic project", seed.includes("Refusing to seed") && seed.includes("CONFIRM_SYNTHETIC_DEMO") && seed.includes("DEMO_PASSWORD") && seed.includes("/^demo-/"));

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok || !r.detail ? "" : `\n      ${r.detail}`}`);
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} check(s) failed. Do not deploy yet.` : "\nAll checks passed. This does not prove the deployment is safe; read docs/DEPLOY_RUNBOOK.md.");
process.exit(failed ? 1 : 0);
