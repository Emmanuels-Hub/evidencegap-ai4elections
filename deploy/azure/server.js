// Tiny web server for Azure App Service: serves the built EvidenceGap web app (static files) and forwards /api/* to the
// Firebase backend (Cloud Functions behind Firebase Hosting). No secrets here; the browser signs in with Firebase Auth
// and the backend checks every request. Config: BACKEND_ORIGIN (default below), PORT (set by Azure).
const http = require("node:http");
const https = require("node:https");
const fs = require("node:fs");
const path = require("node:path");

const BACKEND = new URL(process.env.BACKEND_ORIGIN || "https://evidencegap-pilot-7k2.web.app");
const ROOT = path.join(__dirname, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".webp": "image/webp" };
const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" };

function proxy(req, res) {
  const headers = { ...req.headers, host: BACKEND.host };
  delete headers["x-forwarded-for"];
  const up = https.request({ host: BACKEND.hostname, port: 443, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode || 502, { ...r.headers, ...SECURITY });
    r.pipe(res);
  });
  up.on("error", () => { res.writeHead(502, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: { code: "bad_gateway", message: "Backend unreachable" } })); });
  req.pipe(up);
}

function serveStatic(req, res) {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  let file = path.normalize(path.join(ROOT, url));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, "index.html"); // single-page app fallback
  const ext = path.extname(file);
  const cache = file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, { "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": cache, ...SECURITY });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => (req.url || "").startsWith("/api/") ? proxy(req, res) : serveStatic(req, res))
  .listen(process.env.PORT || 8080, () => console.log("EvidenceGap web on", process.env.PORT || 8080, "-> backend", BACKEND.origin));
