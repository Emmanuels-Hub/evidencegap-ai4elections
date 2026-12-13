// Captures screenshots of the running local app (npm run demo) into submission/screenshots/ using the installed Chrome.
// Usage: node scripts/screenshots.mjs        (needs the app running at http://localhost:5173 with the demo data seeded)
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:5173";
const out = new URL("../submission/screenshots/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
mkdirSync(out, { recursive: true });
const executablePath = process.env.E2E_BROWSER;
const browser = await chromium.launch(executablePath ? { executablePath, headless: true } : { channel: "chrome", headless: true });

async function session(width, height, email, fn) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(BASE + "/");
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill("demo-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation").waitFor({ timeout: 30_000 });
  try { await fn(page); } finally { await ctx.close(); }
}
const shot = async (page, name) => { await page.waitForTimeout(600); await page.screenshot({ path: `${out}${name}.png`, fullPage: false }); console.log("saved", name); };
const go = async (page, hash, wait) => { await page.goto(`${BASE}/#/${hash}`); await page.getByText(wait).first().waitFor({ timeout: 30_000 }); };

// sign-in page (before signing in)
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(BASE + "/");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await shot(page, "01-sign-in-desktop");
  await ctx.close();
}
await session(1280, 800, "reviewer@demo.test", async (page) => {
  await page.getByRole("button", { name: "Got it, start" }).click();
  await go(page, "overview", /\d+ of 40/); await shot(page, "02-coverage-desktop");
  await page.getByRole("heading", { name: "Coverage by state" }).evaluate((el) => el.scrollIntoView({ block: "start" })); await shot(page, "10-state-map-desktop");
  await go(page, "triage", "Waiting for a person"); await shot(page, "03-triage-desktop");
  await go(page, "evidence", "Submit a report"); await shot(page, "04-evidence-desktop");
  await go(page, "help", "What the words mean"); await shot(page, "05-help-glossary-desktop");
  await page.getByRole("combobox", { name: "Language" }).selectOption({ label: "Naijá (Pidgin)" });
  await go(page, "overview", /\d+ of 40/); await shot(page, "06-coverage-pidgin-draft-desktop");
  await page.getByRole("combobox", { name: /Language/ }).selectOption({ label: "English" });
  await go(page, "conclusions", "Check a draft conclusion");
  await page.getByLabel("Title").fill("Screenshot draft");
  await page.getByLabel("Draft conclusion").fill("Reports for PU-001 to PU-028 state opening at 08:30. The election was free and fair.");
  await page.getByRole("button", { name: "Save draft" }).click();
  const draft = page.locator("li").filter({ hasText: "Screenshot draft" }).first();
  await draft.waitFor({ timeout: 30_000 });
  await draft.getByRole("button", { name: "Check against evidence", exact: true }).click();
  await page.getByText("Review state:").first().waitFor({ timeout: 60_000 });
  await draft.scrollIntoViewIfNeeded();
  await shot(page, "07-conclusion-checked-desktop");
});
await session(390, 844, "contributor@demo.test", async (page) => {
  await page.getByRole("button", { name: "Got it, start" }).click();
  await shot(page, "08-contributor-phone");
});
await session(390, 844, "reviewer@demo.test", async (page) => {
  await page.getByRole("button", { name: "Got it, start" }).click();
  await go(page, "overview", /\d+ of 40/); await shot(page, "09-coverage-phone");
});
await browser.close();
