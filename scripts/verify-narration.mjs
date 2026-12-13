// Checks the narrated video: its length, and that there is sound while captions are spoken and quiet between them.
// Usage: node scripts/verify-narration.mjs
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const FILE = "submission/video/evidencegap-user-journey-narrated.webm";
const tl = JSON.parse(readFileSync("submission/video/narration/timeline.json", "utf8"));
const srv = createServer((q, r) => {
  if (q.url === "/") { r.writeHead(200, { "Content-Type": "text/html" }); return r.end("<video id=v src=/n.webm></video>"); }
  r.writeHead(200, { "Content-Type": "video/webm" }); r.end(readFileSync(FILE));
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
const b = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage();
await p.goto(`http://127.0.0.1:${srv.address().port}/`);
const res = await p.evaluate(async () => {
  const v = document.getElementById("v");
  await new Promise((r) => (v.readyState >= 2 ? r() : v.addEventListener("loadeddata", r, { once: true })));
  const ac = new AudioContext();
  const src = ac.createMediaElementSource(v);
  const an = ac.createAnalyser(); an.fftSize = 2048; src.connect(an); an.connect(ac.destination);
  v.playbackRate = 4;
  const samples = []; const buf = new Float32Array(2048);
  await v.play();
  await new Promise((resolve) => {
    const tick = () => { an.getFloatTimeDomainData(buf); let pk = 0; for (const x of buf) pk = Math.max(pk, Math.abs(x)); samples.push([v.currentTime, pk]); if (v.ended) resolve(); else setTimeout(tick, 40); };
    tick();
  });
  return { endSeconds: +v.currentTime.toFixed(1), samples };
});
// Sound during each caption's speech window, and the loudest moment in the 1 s before each caption (should be near silence).
const durs = JSON.parse(readFileSync("submission/video/narration/durations.json", "utf8"));
const peakIn = (a, z) => Math.max(0, ...res.samples.filter(([t]) => t >= a && t <= z).map(([, v]) => v));
const rows = tl.map((c, k) => { const a = c.at / 1000 + 0.25; return { caption: k, speech: +peakIn(a + 0.3, a + durs[k] - 0.3).toFixed(3), before: +peakIn(a - 1.0, a - 0.2).toFixed(3) }; });
const silent = rows.filter((r) => r.speech < 0.02).map((r) => r.caption);
console.log(JSON.stringify({ endSeconds: res.endSeconds, captionsWithSpeech: rows.length - silent.length, captionsSilent: silent, quietestGapBeforeCaption: Math.min(...rows.slice(1).map((r) => r.before)) }));

await b.close(); srv.close();
