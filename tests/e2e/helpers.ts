import { createRequire } from "node:module";
import { chromium, type Browser, type BrowserContext, type ElementHandle, type Locator, type Page } from "playwright-core";

export const BASE = "http://localhost:5173";
const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

export async function launch(): Promise<Browser> {
  const executablePath = process.env["E2E_BROWSER"];
  return chromium.launch(executablePath ? { executablePath, headless: true } : { channel: "chrome", headless: true });
}

/** Records uncaught page errors (React render crashes, unhandled rejections). Expected HTTP errors are not page errors. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

export async function newPage(browser: Browser, width: number, height: number): Promise<{ ctx: BrowserContext; page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  return { ctx, page, errors: watchErrors(page) };
}

export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto(BASE + "/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("demo-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("navigation", { name: "Project" }).waitFor({ timeout: 30_000 });
}

export async function navLinks(page: Page): Promise<string[]> {
  return page.getByRole("navigation", { name: "Project" }).getByRole("link").allInnerTexts();
}

export async function noHorizontalOverflow(page: Page): Promise<{ scrollWidth: number; innerWidth: number }> {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
}

interface AxeViolation { id: string; impact: string | null; help: string; nodes: Array<{ target: unknown[] }> }

/** Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on the current page and returns readable violation summaries. */
export async function axeViolations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate(async () => {
    const axe = (globalThis as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: AxeViolation[] }> } }).axe;
    return axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
  });
  return result.violations.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => JSON.stringify(n.target)).join(", ")}`);
}

/** Press Tab until `target` has focus. Fails if it cannot be reached with the keyboard alone. */
export async function tabTo(page: Page, target: Locator, maxTabs = 200): Promise<void> {
  const handle = (await target.first().elementHandle()) as ElementHandle<HTMLElement> | null;
  if (!handle) throw new Error("tabTo: target not found");
  for (let i = 0; i < maxTabs; i++) {
    if (await page.evaluate((el) => document.activeElement === el, handle)) return;
    await page.keyboard.press("Tab");
  }
  if (await page.evaluate((el) => document.activeElement === el, handle)) return;
  throw new Error("tabTo: element was not reachable by keyboard within " + maxTabs + " Tab presses: " + (await handle.evaluate((el) => el.outerHTML.slice(0, 120))));
}

/** The focus indicator of the element that currently has focus. */
export async function focusStyle(page: Page): Promise<{ tag: string; outlineStyle: string; outlineWidth: number }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    return { tag: el.tagName.toLowerCase(), outlineStyle: cs.outlineStyle, outlineWidth: parseFloat(cs.outlineWidth) };
  });
}

/** Visible controls that are smaller than `min` px in height (the design system asks for 44px primary targets). */
export async function smallTargets(page: Page, min = 44): Promise<string[]> {
  return page.evaluate((minHeight) => {
    const out: string[] = [];
    const sel = "button, input:not([type=radio]):not([type=checkbox]):not([type=hidden]), select, textarea, nav a, .skip-link";
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue; // hidden or off-screen
      if (el.classList.contains("skip-link") && r.bottom <= 0) continue;
      if (r.height + 0.5 < minHeight) out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 30)}" ${Math.round(r.height)}px`);
    }
    return out;
  }, min);
}

/** On a failure, say what the user would have seen: URL, alerts and the start of the main region. */
export async function diagnose(page: Page): Promise<string> {
  const alerts = await page.getByRole("alert").allInnerTexts().catch(() => []);
  const main = await page.locator("main").innerText().catch(() => "");
  return `URL ${page.url()}
ALERTS ${JSON.stringify(alerts)}
MAIN ${main.replace(/\s+/g, " ").slice(0, 1500)}`;
}
