// Joins the silent user-journey video with its narration clips, in Chrome (no extra tools needed).
// Input:  submission/video/evidencegap-user-journey.webm, submission/video/narration/{timeline.json, NN.wav}
// Output: submission/video/evidencegap-user-journey-narrated.webm  (video + voice; plays in real time, so it takes as long as the video)
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { chromium } from "playwright-core";


/** Browser-recorded WebM has no total length, so players cannot show a timeline or seek well. This writes a Duration (ms) into the Segment Info. */
function withDuration(buf, ms) {
  const vint = (at) => { const b = buf[at]; let len = 1; while (len <= 8 && !(b & (0x80 >> (len - 1)))) len++; let v = b & (0xff >> len); for (let k = 1; k < len; k++) v = v * 256 + buf[at + k]; return { len, v, unknown: v === 2 ** (7 * len) - 1 }; };
  const idLen = (at) => { const b = buf[at]; return b & 0x80 ? 1 : b & 0x40 ? 2 : b & 0x20 ? 3 : 4; };
  let at = 0;
  const hdr = vint(at + 4); at += 4 + hdr.len + hdr.v;                  // EBML header
  if (buf.readUInt32BE(at) !== 0x18538067) return buf;                   // Segment
  const seg = vint(at + 4); at += 4 + seg.len;
  while (at < buf.length) {
    const il = idLen(at); const id = buf.readUIntBE(at, il); const sz = vint(at + il);
    const body = at + il + sz.len;
    if (id === 0x1549a966) {                                             // Info
      const content = buf.subarray(body, body + sz.v);
      for (let p = 0; p < content.length; ) {                           // already has a Duration? overwrite it
        const cil = idLen(body + p); const cid = buf.readUIntBE(body + p, cil); const csz = vint(body + p + cil);
        if (cid === 0x4489 && csz.v === 8) { buf.writeDoubleBE(ms, body + p + cil + csz.len); return buf; }
        p += cil + csz.len + csz.v;
      }
      const dur = Buffer.alloc(11); dur[0] = 0x44; dur[1] = 0x89; dur[2] = 0x88; dur.writeDoubleBE(ms, 3);
      const newContent = Buffer.concat([content, dur]);
      const size = Buffer.alloc(8); size[0] = 0x01; size.writeUIntBE(newContent.length, 2, 6);
      return Buffer.concat([buf.subarray(0, at), buf.subarray(at, at + il), size, newContent, buf.subarray(body + sz.v)]);
    }
    if (sz.unknown) break;
    at = body + sz.v;
  }
  return buf;
}

const DIR = "submission/video";
const timeline = JSON.parse(readFileSync(join(DIR, "narration", "timeline.json"), "utf8"));
const LEAD_MS = Number(process.env.NARRATION_LEAD_MS ?? 250); // the voice starts a moment after the caption appears

const types = { ".webm": "video/webm", ".wav": "audio/wav", ".html": "text/html" };
const page_html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000">
<video id="v" src="/evidencegap-user-journey.webm" muted playsinline style="width:1280px;height:800px;display:block"></video>
<script>
window.run = async (timeline, lead) => {
  const v = document.getElementById("v");
  await new Promise((r) => (v.readyState >= 2 ? r() : v.addEventListener("loadeddata", r, { once: true })));
  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  const clips = await Promise.all(timeline.map(async (c) => ac.decodeAudioData(await (await fetch("/narration/" + String(c.i).padStart(2, "0") + ".wav")).arrayBuffer())));
  const vs = v.captureStream();
  const stream = new MediaStream([...vs.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  rec.start(1000);
  await v.play();
  const t0 = ac.currentTime - v.currentTime;
  timeline.forEach((c, k) => { const s = ac.createBufferSource(); s.buffer = clips[k]; s.connect(dest); s.start(t0 + (c.at + lead) / 1000); });
  await new Promise((r) => v.addEventListener("ended", r, { once: true }));
  await new Promise((r) => setTimeout(r, 500));
  rec.stop();
  await done;
  const blob = new Blob(parts, { type: mime });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { mime, b64: btoa(bin), seconds: v.currentTime };
};
</script>`;

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (url === "/") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(page_html); }
  const file = join(DIR, url.replace(/^\/+/, "").replace(/\.\./g, ""));
  if (!existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const port = server.address().port;

const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(`http://127.0.0.1:${port}/`);
console.log("Joining video and narration in real time (about as long as the video)…");
const { mime, b64, seconds } = await page.evaluate(([t, l]) => window.run(t, l), [timeline, LEAD_MS]);
const out = join(DIR, "evidencegap-user-journey-narrated.webm");
writeFileSync(out, withDuration(Buffer.from(b64, "base64"), Math.round(seconds * 1000) + 500));
console.log(`Wrote ${out} (${mime}, ${(Buffer.byteLength(b64, "base64") / 1e6).toFixed(1)} MB)`);
await browser.close();
server.close();
