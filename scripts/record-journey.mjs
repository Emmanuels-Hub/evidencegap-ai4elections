// Records a captioned USER-JOURNEY video of the LOCAL demo (emulators, synthetic data, mock AI): an observer sends a report,
// a reviewer checks coverage, reviews AI suggestions and tests a statement against the evidence.
// Usage: run `npm run demo` in another terminal, then: node scripts/record-journey.mjs
// Re-runs: reset the LOCAL emulator data first (re-run `npm run demo`), or earlier drafts and duplicate reports clutter the screens.
// Output: submission/video/evidencegap-user-journey.webm. Never point this at a hosted site.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:5173";
const OUT = "submission/video";
const TMP = OUT + "/.raw-journey";
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });

const browser = await chromium.launch(process.env.E2E_BROWSER ? { executablePath: process.env.E2E_BROWSER } : { channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: TMP, size: { width: 1280, height: 800 } } });
const page = await ctx.newPage();
const T0 = Date.now(); // the video starts when the page is created
const wait = (ms) => page.waitForTimeout(ms);
// Narration (optional): if submission/video/narration/durations.json exists, each caption stays up at least as long as its spoken clip.
const NARR = OUT + "/narration";
let DUR = [];
try { DUR = JSON.parse(readFileSync(NARR + "/durations.json", "utf8")); } catch { /* no narration yet */ }
const timeline = []; // { i, at (ms from video start), text (spoken form) }
/** The words a voice should say for a caption: tags removed, codes said in plain words. */
const speechOf = (html) => html.replace(/<div[^>]*>/g, ". ").replace(/<[^>]+>/g, "").replace(/→/g, ", then").replace(/PU-001 to PU-028/g, "polling units 1 to 28").replace(/PU-0?(\d+)/g, "polling unit $1").replace(/…/g, ",").replace(/Yorùbá/g, "Yoruba").replace(/Naijá/g, "Naija").replace(/\s+/g, " ").replace(/\.\s*\./g, ".").trim();
const log = [];
const step = async (name, fn) => { try { await fn(); log.push("ok   " + name); } catch (e) { log.push("skip " + name + ": " + String(e).split("\n")[0]); await page.screenshot({ path: OUT + "/fail-" + name.replace(/\W+/g, "-") + ".png" }).catch(() => undefined); } };

/** A caption bar at the bottom of the screen; `title` makes it a full-screen card. Re-created if the page reloads. */
async function caption(text, { title = false, ms = 4500 } = {}) {
  const i = timeline.length;
  timeline.push({ i, at: Date.now() - T0, text: speechOf(text) });
  if (DUR[i]) ms = Math.round(DUR[i] * 1000) + 400; // with a voice, each caption stays exactly as long as it is spoken
  await page.evaluate(({ text, title }) => {
    let el = document.getElementById("__cap");
    if (!el) {
      el = document.createElement("div");
      el.id = "__cap";
      document.body.appendChild(el);
    }
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = title
      ? "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#0B1620;color:#fff;font:600 34px/1.35 'Instrument Sans',system-ui,sans-serif;text-align:center;padding:60px"
      : "pointer-events:none;position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;max-width:1080px;width:calc(100% - 80px);background:rgba(11,22,32,.94);color:#fff;font:600 24px/1.4 'Instrument Sans',system-ui,sans-serif;padding:18px 26px;border-radius:14px;border-left:8px solid #F2B23A;box-shadow:0 10px 30px rgba(0,0,0,.35)";
    el.innerHTML = text;
  }, { text, title });
  await wait(ms);
}
const clearCaption = () => page.evaluate(() => document.getElementById("__cap")?.remove());

async function signIn(email) {
  await page.goto(BASE + "/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("demo-password-123"); // emulator-only demo password, published in the README
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation", { name: "Project" }).waitFor({ timeout: 45_000 });
  await page.getByRole("button", { name: "Got it, start" }).click({ timeout: 4000 }).catch(() => undefined);
}

// ---------------------------------------------------------------------------------------------------------------------
await page.goto(BASE + "/");
await caption("EvidenceGap<div style='font-weight:400;font-size:26px;max-width:900px'>Helps reviewers see what election-observation reports actually support, and what is missing.</div><div style='font-weight:400;font-size:20px;color:#F2B23A'>A prototype with made-up data. The AI here is a simple stand-in.</div>", { title: true, ms: 6000 });
await caption("<b>An observer sends a report</b> → <b>a reviewer checks it</b> → <b>a statement is tested</b>.<div style='font-weight:400;font-size:22px'>The computer suggests. People decide.</div>", { title: true, ms: 4500 });
await clearCaption();

await step("observer sends a report", async () => {
  await signIn("contributor@demo.test");
  await caption("<b>1. The observer.</b> A citizen observer signs in. They see only their own reports, nothing else.", { ms: 4500 });
  await page.getByRole("heading", { name: "Submit a report" }).waitFor();
  await page.getByLabel("Report text").pressSequentially(`At fictional polling unit PU-035, voting opened at 08:40 WAT. About ${20 + Math.floor(Math.random() * 60)} people were queuing; it was orderly.`, { delay: 8 });
  await wait(800);
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByText("Submitted. Processing has started.").waitFor({ timeout: 30_000 });
  await caption("Sent. It is stored <b>exactly as written</b>, with a fingerprint, so nobody can quietly change it.", { ms: 5000 });
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email").waitFor({ timeout: 15_000 });
});

await step("reviewer: coverage", async () => {
  await signIn("reviewer@demo.test");
  await page.getByRole("link", { name: "Coverage", exact: true }).click();
  await page.getByText(/\d+ of 40/).first().waitFor({ timeout: 30_000 });
  await caption("<b>2. The reviewer.</b> First question: how many of the reports we expected have actually arrived?", { ms: 5000 });
  await caption("We planned for 40 places. Reports exist for some of them. The rest are shown as <b>unknown</b>, never as proof that something went wrong.", { ms: 6000 });
  await page.getByRole("heading", { name: "Coverage by state" }).scrollIntoViewIfNeeded();
  await caption("The same picture by state. Every state is the same size, so no state looks more important. Tiny numbers are hidden to protect people.", { ms: 6000 });
  await page.mouse.wheel(0, -3000);
});

await step("reviewer: a report", async () => {
  await page.getByRole("link", { name: "Evidence", exact: true }).click();
  await wait(700);
  await page.locator("main a, main li button").first().click();
  await caption("Each report is shown exactly as it was sent. Every claim the computer finds points back to the exact words in the report.", { ms: 6000 });
});

await step("reviewer: triage", async () => {
  await page.getByRole("link", { name: "Triage", exact: true }).click();
  await page.getByRole("heading", { name: /Waiting for a person/ }).waitFor({ timeout: 30_000 });
  await caption("<b>3. AI suggests, a person decides.</b> The computer proposes a problem category and how serious it looks, and says why.", { ms: 6000 });
  await page.getByRole("button", { name: "Confirm the suggestion" }).first().scrollIntoViewIfNeeded();
  await caption("The reviewer confirms, changes or rejects it. Changing or rejecting needs a written reason. Every decision is kept; nothing is overwritten.", { ms: 5000 });
  await page.getByRole("button", { name: "Confirm the suggestion" }).first().click();
  await page.getByRole("status").filter({ hasText: "Saved" }).waitFor({ timeout: 30_000 });
  await wait(900);
});

await step("reviewer: test statements", async () => {
  await page.getByRole("link", { name: "Conclusions" }).click();
  await page.getByRole("heading", { name: "Check a draft conclusion" }).waitFor();
  await caption("<b>4. Test a statement against the evidence.</b> Before anyone says something in public, check what the reports really support.", { ms: 5500 });
  const tests = [
    ["Reports for PU-001 to PU-028 state opening at 08:30.", "This one is <b>supported</b>: each of those places has a confirmed report that says so."],
    ["All 40 polling units opened at 08:30.", "This one is <b>not supported</b>: 12 places have no report. Unknown is not the same as 'yes'."],
    ["The election was free and fair.", "This one is <b>refused</b>. The tool never judges whether an election was valid, fair or fraudulent. That is for people and institutions."],
  ];
  for (const [t, why] of tests) {
    await page.getByLabel("Draft conclusion").fill(t);
    await page.getByRole("button", { name: "Save draft" }).click();
    const li = page.locator("li").filter({ hasText: t }).first();
    await li.waitFor();
    await li.getByRole("button", { name: "Check against evidence" }).click();
    await page.getByText("Assessment running").first().waitFor({ state: "visible", timeout: 5_000 }).catch(() => undefined);
    await page.getByText("Assessment running").first().waitFor({ state: "hidden", timeout: 60_000 }).catch(() => undefined);
    await wait(600);
    await li.getByText("Review state:").first().scrollIntoViewIfNeeded().catch(() => undefined);
    await page.mouse.wheel(0, 220);
    await caption(why, { ms: 6500 });
    await clearCaption();
  }
  await caption("Even a supported result is only a suggestion. It can be exported only after a reviewer accepts it, and the export says it is not independently verified.", { ms: 6500 });
});

await step("languages", async () => {
  const lang = page.locator(".lang-pick select");
  await lang.selectOption({ label: "Naijá (Pidgin)" });
  await wait(1200);
  await lang.selectOption({ label: "Hausa" });
  await caption("<b>5. For everyone.</b> The screens also come in Nigerian Pidgin, Hausa, Yorùbá and Igbo, with help on every technical word and a Listen button. The translations are drafts that native speakers still need to check, and the screen says so.", { ms: 6500 });
  await lang.selectOption({ label: "English" });
  await wait(800);
});

await step("report a problem", async () => {
  await page.getByRole("link", { name: "Report a problem" }).click();
  await caption("Anyone can report a problem with a result. It goes to a named human role, who must answer in writing.", { ms: 5500 });
});

await caption("What EvidenceGap does <b>not</b> do<div style='font-weight:400;font-size:24px;max-width:960px;line-height:1.6'>It never decides winners, validity or fraud, and never identifies voters. It is not approved for real elections.</div><div style='font-size:22px;color:#F2B23A'>AI proposes. People decide.</div>", { title: true, ms: 7000 });

await ctx.close();
await browser.close();
mkdirSync(NARR, { recursive: true });
writeFileSync(NARR + "/timeline.json", JSON.stringify(timeline, null, 2));
console.log(log.join("\n"));
const raw = readdirSync(TMP).find((f) => f.endsWith(".webm"));
if (!raw) { console.error("No video was written."); process.exit(1); }
renameSync(TMP + "/" + raw, OUT + "/evidencegap-user-journey.webm");
rmSync(TMP, { recursive: true, force: true });
console.log("Video: " + OUT + "/evidencegap-user-journey.webm");
