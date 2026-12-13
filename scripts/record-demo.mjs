// Records a silent walkthrough of the LOCAL demo (emulators, synthetic data, mock AI) as a .webm video.
// Usage: start `npm run demo` in another terminal, then: node scripts/record-demo.mjs
// Output: submission/video/evidencegap-walkthrough.webm. Never point this at a hosted site.
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:5173";
const OUT = "submission/video";
const TMP = OUT + "/.raw";
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });

const browser = await chromium.launch(process.env.E2E_BROWSER ? { executablePath: process.env.E2E_BROWSER } : { channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: TMP, size: { width: 1280, height: 800 } } });
const page = await ctx.newPage();
const pause = (ms = 1800) => page.waitForTimeout(ms);
const step = async (name, fn) => { try { await fn(); console.log("ok   " + name); } catch (e) { console.log("skip " + name + ": " + String(e).split("\n")[0]); await page.screenshot({ path: TMP + "/../fail-" + name.split(":")[0].replace(/\W+/g, "-") + ".png" }).catch(() => undefined); } };
const draft = async (t) => { await page.getByLabel("Draft conclusion").fill(t); await page.getByRole("button", { name: "Save draft" }).click(); await page.locator("li").filter({ hasText: t }).first().waitFor(); };

await step("sign in as reviewer", async () => {
  await page.goto(BASE + "/");
  await pause(1500);
  await page.getByLabel("Email").fill("reviewer@demo.test");
  await page.getByLabel("Password").fill("demo-password-123"); // emulator-only demo password, published in the README
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation", { name: "Project" }).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "Got it, start" }).click({ timeout: 5000 }).catch(() => undefined);
  await pause();
});
await step("coverage: 28 of 40, unknown is not misconduct, state map", async () => {
  await page.getByRole("link", { name: "Coverage", exact: true }).click();
  await page.getByText("28 of 40").first().waitFor();
  await pause(3000);
  await page.getByRole("heading", { name: "Coverage by state" }).scrollIntoViewIfNeeded();
  await pause(3500);
  await page.mouse.wheel(0, -2000);
  await pause(800);
});
await step("evidence: a report kept exactly as sent", async () => {
  await page.getByRole("link", { name: "Evidence", exact: true }).click();
  await pause(2000);
  await page.locator("main a, main li button").first().click();
  await pause(3500);
});
await step("triage: AI suggests, a person confirms", async () => {
  await page.getByRole("link", { name: "Triage", exact: true }).click();
  await page.getByRole("heading", { name: /Waiting for a person/ }).waitFor({ timeout: 30_000 });
  await pause(2500);
  await page.getByRole("button", { name: "Confirm the suggestion" }).first().click();
  await page.getByRole("status").filter({ hasText: "Saved" }).waitFor({ timeout: 30_000 });
  await pause(2500);
});
await step("conclusions: supported claim vs refused validity claim", async () => {
  await page.getByRole("link", { name: "Conclusions" }).click();
  await page.getByRole("heading", { name: "Check a draft conclusion" }).waitFor();
  await pause(1500);
  for (const t of ["Reports for PU-001 to PU-028 state opening at 08:30.", "All 40 polling units opened at 08:30.", "The election was free and fair."]) await draft(t);
  for (const t of ["Reports for PU-001", "All 40 polling units", "The election was free"]) {
    const li = page.locator("li").filter({ hasText: t }).first();
    await li.getByRole("button", { name: "Check against evidence" }).click();
    await li.getByText(/Review state:|Insufficient evidence|out of scope|Out of scope|cannot assess|refus/i).first().waitFor({ timeout: 45_000 }).catch(() => undefined);
    await pause(3000);
    await li.scrollIntoViewIfNeeded();
    await pause(2500);
  }
});
await step("languages: Pidgin and Hausa (draft notice)", async () => {
  const lang = page.locator(".lang-pick select");
  await lang.selectOption({ label: "Naijá (Pidgin)" });
  await pause(3500);
  await lang.selectOption({ label: "Hausa" });
  await pause(3500);
  await lang.selectOption({ label: "English" });
  await pause(1200);
});
await step("report a problem path", async () => {
  await page.getByRole("link", { name: "Report a problem" }).click();
  await pause(3000);
});
await step("help glossary", async () => {
  await page.getByRole("link", { name: "Help" }).click();
  await pause(3500);
});

await ctx.close(); // flushes the video
await browser.close();
const raw = readdirSync(TMP).find((f) => f.endsWith(".webm"));
if (!raw) { console.error("No video was written."); process.exit(1); }
renameSync(TMP + "/" + raw, OUT + "/evidencegap-walkthrough.webm");
rmSync(TMP, { recursive: true, force: true });
console.log("Video: " + OUT + "/evidencegap-walkthrough.webm");
