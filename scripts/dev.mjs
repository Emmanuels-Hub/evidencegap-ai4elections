import { spawn } from "node:child_process";

const run = (cmd, args) => spawn(cmd, args, { stdio: "inherit", shell: true });
// Build functions once, then start emulators and Vite.
const build = run("npm", ["run", "build", "-w", "@evidencegap/functions"]);
build.on("exit", (code) => {
  if (code !== 0) process.exit(code ?? 1);
  run("npx", ["firebase", "emulators:start", "--project", "demo-evidencegap"]);
  run("npm", ["run", "dev", "-w", "@evidencegap/web"]);
});
