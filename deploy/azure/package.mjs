// Builds deploy/azure/app.zip = server.js + package.json + public/ (the web build). Uses tar.
import { cpSync, rmSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
const out = "deploy/azure/.stage";
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
cpSync("apps/web/dist", out + "/public", { recursive: true });
cpSync("deploy/azure/server.js", out + "/server.js");
cpSync("deploy/azure/package.json", out + "/package.json");
rmSync("deploy/azure/app.zip", { force: true });
// bsdtar (built into Windows 10+) and macOS tar write zip with forward-slash paths, which Linux App Service needs
// (PowerShell 5.1 Compress-Archive writes backslashes and breaks the folder layout).
execFileSync(process.platform === "win32" ? "C:\\Windows\\System32\\tar.exe" : "tar", ["-a", "-c", "-f", "deploy/azure/app.zip", "-C", out, "."], { stdio: "inherit" });
rmSync(out, { recursive: true, force: true });
console.log("wrote deploy/azure/app.zip");
