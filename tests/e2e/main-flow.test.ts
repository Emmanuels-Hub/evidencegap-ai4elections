import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright-core";
import { BASE, axeViolations, diagnose, focusStyle, launch, navLinks, newPage, noHorizontalOverflow, signIn, smallTargets, tabTo } from "./helpers";

/**
 * Real-browser tests against the local emulators: synthetic data, MOCK provider. They cover the reviewer path from coverage
 * to a downloaded export and its invalidation, the contributor path on a phone, and keyboard-only review at 390 and 1440 px.
 * Results here say nothing about a live AI model.
 */
let browser: Browser;
beforeAll(async () => { browser = await launch(); }, 120_000);
afterAll(async () => { await browser?.close(); });

const draft = (page: Page, text: string) => page.getByLabel("Draft conclusion").fill(text);
const item = (page: Page, text: string) => page.locator("li").filter({ hasText: text }).first();

describe("reviewer: coverage, conclusion, review, export, revoked source (desktop 1440 px)", () => {
  it("runs the whole reviewed-export path and invalidates the export when a cited source is withdrawn", async () => {
    const { ctx, page, errors } = await newPage(browser, 1440, 900);
    try {
      await signIn(page, "reviewer@demo.test");
      expect(await navLinks(page)).toEqual(["Coverage", "Evidence", "Triage", "Conclusions", "Related reports", "Verification", "Audit"]);

      // Coverage shows the numerator, the denominator and what it means.
      await page.getByRole("link", { name: "Coverage", exact: true }).click();
      await page.getByText("28 of 40").first().waitFor();
      expect(await page.locator("main").innerText()).toMatch(/\(70%\)[\s\S]*Denominator: 40 applicable expected slots/);
      expect(await page.locator("main").innerText()).toMatch(/Unknown, not proof of misconduct/);
      expect(await page.locator(".screen-intro").innerText()).toMatch(/See how many of the reports we expected have arrived/); // each screen says in one plain sentence what it is for
      // The state tile map: one equal tile per state, readable as sentences, with a table behind it.
      await page.getByRole("heading", { name: "Coverage by state" }).waitFor();
      expect(await page.locator(".statemap li").count()).toBe(37);
      expect(await page.locator(".statemap").innerText()).toMatch(/Kano: \d of 5 expected reports confirmed/);
      expect(await page.locator(".statemap").innerText()).toMatch(/Oyo: not in the plan|Oyo: \d of 5/);
      await page.getByText("Show the same figures as a table").click();
      expect(await page.getByRole("region", { name: "Coverage by state" }).getByRole("row").count()).toBeGreaterThan(1);
      expect(await axeViolations(page), "axe on Coverage").toEqual([]);

      // Triage: the AI only suggests; a reviewer confirms; small counts stay hidden.
      await page.getByRole("link", { name: "Triage", exact: true }).click();
      await page.getByRole("heading", { name: "Waiting for a person (28)" }).waitFor({ timeout: 30_000 });
      expect(await page.locator("main").innerText()).toMatch(/AI suggests/);
      expect(await axeViolations(page), "axe on Triage").toEqual([]);
      await page.getByRole("button", { name: "Confirm the suggestion" }).first().click();
      // The saved decision is announced in words and with the check animation (the animation is decoration only).
      const toast = page.getByRole("status").filter({ hasText: "Saved. Your decision is recorded." });
      await toast.waitFor({ timeout: 30_000 });
      await toast.locator("svg").first().waitFor({ timeout: 15_000 });
      await page.getByRole("heading", { name: "Waiting for a person (27)" }).waitFor({ timeout: 30_000 });
      await page.getByText("Confirmed by a person", { exact: true }).first().waitFor();
      expect(await page.locator("main").innerText()).toMatch(/hidden/); // one confirmed item is below the minimum group size

      // Draft conclusions.
      await page.getByRole("link", { name: "Conclusions" }).click();
      await page.getByRole("heading", { name: "Check a draft conclusion" }).waitFor();
      expect(await page.locator(".screen-intro").innerText()).toMatch(/Test a statement against the evidence/);
      {
        const form = await page.locator(".workbench form").boundingBox();
        expect(form!.width, "the draft form is the narrow left column on a wide screen").toBeLessThan(700);
      }
      for (const t of ["All 40 polling units opened at 08:30.", "Reports for PU-001 to PU-028 state opening at 08:30."]) {
        await draft(page, t);
        await page.getByRole("button", { name: "Save draft" }).click();
        await item(page, t).waitFor();
      }
      const all = item(page, "All 40 polling units");
      await all.getByRole("button", { name: "Check against evidence" }).click();
      await all.getByText("Insufficient evidence", { exact: false }).first().waitFor({ timeout: 30_000 });
      expect(await all.innerText()).toMatch(/28 cleanly supported[\s\S]*12 without a confirmed observation/);
      expect(await all.innerText()).toMatch(/MOCK provider/);

      const subset = item(page, "Reports for PU-001");
      await subset.getByRole("button", { name: "Check against evidence" }).click();
      await subset.getByText("Review state:").waitFor({ timeout: 30_000 });
      expect(await subset.innerText()).toMatch(/✔ Supported/);
      expect(await axeViolations(page), "axe on an open assessment").toEqual([]);

      // Export is unavailable until a reviewer decides, and says why.
      expect(await subset.getByRole("button", { name: "Export Markdown" }).isDisabled()).toBe(true);
      expect(await subset.innerText()).toMatch(/available after a reviewer accepts or revises/);
      await subset.getByRole("button", { name: "Accept", exact: true }).click();
      await subset.getByText("Accepted by a reviewer").waitFor();

      await subset.getByRole("button", { name: "Export Markdown" }).click();
      const downloadBtn = subset.getByRole("button", { name: "Download Markdown" });
      await downloadBtn.waitFor({ timeout: 30_000 });
      const [dl] = await Promise.all([page.waitForEvent("download"), downloadBtn.click()]);
      expect(dl.suggestedFilename()).toMatch(/^evidencegap-[0-9a-f]{8}\.md$/);
      const md = readFileSync((await dl.path())!, "utf8");
      for (const must of ["# EvidenceGap reviewed assessment", "Snapshot ID:", "Validation status: **validated**", "**28 of 40**", "SYNTHETIC DATA", "MOCK MODE", "Accepted", "cannot be recalled"]) expect(md).toContain(must);
      expect(md).not.toMatch(/(^|[^\\])</m);
      await subset.getByText("A downloaded copy cannot be recalled", { exact: false }).first().waitFor();

      // Withdraw a cited source from the evidence screen.
      const evidenceId = /revision `([0-9a-f-]{36})_r1`/.exec(md)![1]!;
      await page.goto(`${BASE}/#/evidence/${evidenceId}`);
      await page.getByRole("heading", { name: `Evidence ${evidenceId.slice(0, 8)}` }).waitFor();
      await page.getByLabel("Reason").first().fill("Observer withdrew the report (synthetic)");
      await page.getByRole("button", { name: /^Withdraw/ }).click();
      await page.getByText("Eligibility: withdrawn").waitFor({ timeout: 30_000 });

      // The assessment is invalidated, accept and revise are gone, and the export can no longer be downloaded.
      await page.getByRole("link", { name: "Conclusions" }).click();
      const again = item(page, "Reports for PU-001");
      await again.getByRole("button", { name: "Show latest result" }).click();
      await again.getByText("INVALIDATED", { exact: false }).first().waitFor({ timeout: 30_000 });
      expect(await again.getByRole("button", { name: "Accept", exact: true }).count()).toBe(0);
      await again.getByText("Invalidated", { exact: true }).first().waitFor({ timeout: 30_000 });
      expect(await again.getByRole("button", { name: "Download Markdown" }).count()).toBe(0);
      expect(await again.getByRole("button", { name: "Export Markdown" }).isDisabled()).toBe(true);

      // Audit trail records the lifecycle (metadata only).
      await page.getByRole("link", { name: "Audit" }).click();
      const table = page.getByRole("region", { name: "Audit events table" });
      await table.waitFor({ timeout: 30_000 }); // the first page must have rendered before we look for more
      const wanted = ["export.requested", "export.built", "export.downloaded", "export.invalidated"];
      for (let i = 0; i < 12; i++) {
        const text = await page.locator("main").innerText();
        if (wanted.every((w) => text.includes(w))) break;
        const more = page.getByRole("button", { name: "Show more" });
        if (!(await more.count())) break;
        const rowsBefore = await table.locator("tbody tr").count();
        await more.click();
        await page.waitForFunction((n) => document.querySelectorAll('[aria-label="Audit events table"] tbody tr').length > n, rowsBefore, { timeout: 15_000 });
      }
      const auditText = await page.locator("main").innerText();
      for (const w of wanted) expect(auditText, `audit shows ${w}`).toContain(w);
      expect(auditText).not.toContain("All 40 polling units"); // draft wording is never in the audit trail
      expect(await axeViolations(page), "axe on Audit").toEqual([]);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });
});

describe("contributor on a phone (390 px): scope, no overflow, drafts survive failures", () => {
  it("sees only their own screens, keeps typed text after a network failure, and has no horizontal overflow", async () => {
    const { ctx, page, errors } = await newPage(browser, 390, 844);
    try {
      await signIn(page, "contributor@demo.test");
      expect(await navLinks(page)).toEqual(["My submissions", "My tasks"]);
      await page.goto(BASE + "/#/audit");
      await page.getByRole("heading", { name: "Submit a report" }).waitFor();
      expect(page.url()).toMatch(/#\/evidence/);

      const ov = await noHorizontalOverflow(page);
      expect(ov.scrollWidth).toBeLessThanOrEqual(ov.innerWidth);
      expect(await axeViolations(page), "axe on My submissions (mobile)").toEqual([]);
      expect(await smallTargets(page), "controls under 44px").toEqual([]);

      // A failed save never loses the draft; the retry succeeds and creates exactly one submission.
      const text = "At fictional polling unit PU-035, voting opened at 08:30 WAT on 1 December 2026. E2E draft.";
      await page.getByLabel("Report text").fill(text);
      await page.route("**/api/v1/**/evidence", (route) => (route.request().method() === "POST" ? route.abort("failed") : route.continue()));
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Network error" }).waitFor();
      expect(await page.getByLabel("Report text").inputValue()).toBe(text);
      await page.unroute("**/api/v1/**/evidence");
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await page.getByText("Submitted. Processing has started.").waitFor({ timeout: 30_000 });
      expect(await page.getByLabel("Report text").inputValue()).toBe("");

      await page.getByRole("heading", { name: /^Evidence [0-9a-f]{8}$/ }).waitFor({ timeout: 30_000 });
      await page.getByText("Text extracted (not verified)").first().waitFor({ timeout: 30_000 });
      const ov2 = await noHorizontalOverflow(page);
      expect(ov2.scrollWidth).toBeLessThanOrEqual(ov2.innerWidth);
      expect(await axeViolations(page), "axe on evidence detail (mobile)").toEqual([]);

      await page.getByRole("link", { name: "My tasks" }).click();
      await page.getByRole("heading", { name: "My tasks" }).waitFor();
      expect(await page.locator("main").innerText()).not.toMatch(/Coverage|Conclusions|Audit/);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });
});

describe.each([{ name: "phone", width: 390, height: 844 }, { name: "desktop", width: 1440, height: 900 }])("keyboard-only review at $width px (AT-17)", ({ width, height }) => {
  it("reaches and operates every step with the keyboard, with a visible 3px focus ring and no overflow", async () => {
    const { ctx, page, errors } = await newPage(browser, width, height);
    try {
      await page.goto(BASE + "/");
      // Sign in with the keyboard.
      await tabTo(page, page.getByLabel("Email"));
      expect((await focusStyle(page)).outlineWidth).toBeGreaterThanOrEqual(3);
      await page.keyboard.press("Control+A"); await page.keyboard.type("reviewer@demo.test");
      await page.keyboard.press("Tab"); await page.keyboard.type("demo-password-123");
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => (document.activeElement as HTMLElement).textContent)).toBe("Sign in");
      await page.keyboard.press("Enter");
      await page.getByRole("navigation", { name: "Project" }).waitFor({ timeout: 30_000 });

      // The first Tab stop is the skip link; Enter moves focus into the main region.
      await page.reload();
      await page.getByRole("navigation", { name: "Project" }).waitFor({ timeout: 30_000 });
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => (document.activeElement as HTMLElement).textContent)).toBe("Skip to main content");
      await page.keyboard.press("Enter");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("main");

      // Navigate by keyboard to Conclusions.
      const nav = page.getByRole("navigation", { name: "Project" }).getByRole("link", { name: "Conclusions" });
      await tabTo(page, nav);
      const ring = await focusStyle(page);
      expect(ring.outlineStyle).not.toBe("none");
      expect(ring.outlineWidth).toBeGreaterThanOrEqual(3);
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Check a draft conclusion" }).waitFor();
      expect(await page.evaluate(() => document.activeElement?.id), "focus moves to main after navigation").toBe("main");

      // Draft, check and accept: keyboard only.
      const text = `All 40 polling units opened at 08:30. Keyboard run ${width}.`;
      await tabTo(page, page.getByLabel("Draft conclusion"));
      await page.keyboard.type(text);
      await tabTo(page, page.getByRole("button", { name: "Save draft" }));
      await page.keyboard.press("Enter");
      const li = item(page, `Keyboard run ${width}`);
      await li.waitFor();
      await tabTo(page, li.getByRole("button", { name: "Check against evidence" }));
      await page.keyboard.press("Enter");
      await li.getByText("Review state:").waitFor({ timeout: 30_000 });
      expect(await li.innerText()).toMatch(/Insufficient evidence/);

      await tabTo(page, li.getByRole("button", { name: "Accept", exact: true }));
      await page.keyboard.press("Enter");
      await li.getByText("Accepted by a reviewer").waitFor();
      // Every export control is reachable and the disabled/enabled state is announced in text.
      await tabTo(page, li.getByRole("button", { name: "Export JSON" }));
      await page.keyboard.press("Enter");
      await li.getByRole("button", { name: "Download JSON" }).waitFor({ timeout: 30_000 });

      const ov = await noHorizontalOverflow(page);
      expect(ov.scrollWidth).toBeLessThanOrEqual(ov.innerWidth);
      expect(await smallTargets(page), "controls under 44px").toEqual([]);
      expect(await axeViolations(page), `axe at ${width}px`).toEqual([]);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });
});

describe("admin: membership and permanent deletion (desktop 1440 px)", () => {
  it("adds a member whose access works at once, revokes it, refuses to remove the last admin, and deletes evidence for good", async () => {
    const { ctx, page, errors } = await newPage(browser, 1440, 900);
    const other = await newPage(browser, 1024, 800);
    try {
      await signIn(page, "admin@demo.test");
      expect(await navLinks(page)).toEqual(["Coverage", "Evidence", "Triage", "Conclusions", "Related reports", "Verification", "Audit", "Coverage plan", "Members", "Deletions"]);

      // Members: add, see the person's access work, change role, revoke.
      await page.getByRole("link", { name: "Members" }).click();
      const membersTable = page.getByRole("region", { name: "Members table" });
      await membersTable.waitFor({ timeout: 30_000 });
      expect(await membersTable.innerText()).toMatch(/admin@demo\.test[\s\S]*Admin/);
      await page.getByLabel("Email address").fill("newcomer@demo.test");
      await page.locator("form select").selectOption("contributor");
      await page.getByRole("button", { name: "Add member" }).click();
      await page.getByText("Added newcomer@demo.test as Contributor.").waitFor();
      await membersTable.getByRole("cell", { name: "newcomer@demo.test", exact: true }).waitFor();
      expect(await axeViolations(page), "axe on Members").toEqual([]);

      await signIn(other.page, "newcomer@demo.test"); // works because the membership took effect at once
      expect(await navLinks(other.page)).toEqual(["My submissions", "My tasks"]);

      await page.getByLabel("Role for newcomer@demo.test").selectOption("analyst");
      await page.getByText("Changed newcomer@demo.test to Analyst.").waitFor();
      const row = page.getByRole("row").filter({ hasText: "newcomer@demo.test" });
      await row.getByRole("button", { name: "Revoke access" }).click();
      await row.getByRole("button", { name: /^Confirm: revoke/ }).click();
      await page.getByText("Revoked newcomer@demo.test.").waitFor();
      await row.getByText("Revoked", { exact: true }).waitFor();
      await other.page.reload();
      await other.page.getByText("Project not found or you are not a member.").waitFor({ timeout: 30_000 }); // access ended at once

      // The last admin cannot be removed.
      const adminRow = page.getByRole("row").filter({ hasText: "admin@demo.test" });
      await adminRow.getByRole("button", { name: "Revoke access" }).click();
      await adminRow.getByRole("button", { name: /^Confirm: revoke/ }).click();
      await page.getByRole("alert").filter({ hasText: "at least one active admin" }).waitFor();

      // Permanent deletion: typed confirmation, immediate hiding, purge, ledger.
      await page.getByRole("link", { name: "Coverage", exact: true }).click();
      await page.getByText(/\d+ of 40/).first().waitFor();
      const before = Number(/(\d+) of 40/.exec(await page.locator("main").innerText())![1]);
      await page.getByRole("link", { name: "Evidence", exact: true }).click();
      await page.getByRole("region", { name: "Evidence table" }).waitFor({ timeout: 30_000 });
      await page.getByRole("row").filter({ hasText: "OBS-028" }).getByRole("link").click();
      const heading = page.getByRole("heading", { name: /^Evidence [0-9a-f]{8}$/ });
      await heading.waitFor();
      const id8 = /Evidence ([0-9a-f]{8})/.exec(await heading.innerText())![1]!;
      await page.getByText("Delete permanently…").click();
      await page.getByLabel("Reason for deletion").fill("Observer withdrew consent (synthetic)");
      const confirmBtn = page.getByRole("button", { name: "Delete permanently" });
      expect(await confirmBtn.isDisabled()).toBe(true); // disabled controls say why
      await page.getByLabel(/^Type DELETE/).fill("DELETE wrong");
      expect(await confirmBtn.isDisabled()).toBe(true);
      await page.getByLabel(/^Type DELETE/).fill(`DELETE ${id8}`);
      expect(await confirmBtn.isDisabled()).toBe(false);
      await confirmBtn.click();
      await page.getByText("has been permanently deleted").waitFor({ timeout: 90_000 });
      expect(await page.locator("main").innerText()).not.toMatch(/At fictional polling unit PU-028/);

      await page.getByRole("link", { name: "Coverage", exact: true }).click();
      await page.getByText(`${before - 1} of 40`).first().waitFor({ timeout: 30_000 });
      await page.getByRole("link", { name: "Evidence", exact: true }).click();
      await page.getByRole("region", { name: "Evidence table" }).waitFor();
      expect(await page.getByRole("row").filter({ hasText: "OBS-028" }).count()).toBe(0);

      await page.getByRole("link", { name: "Deletions" }).click();
      const delTable = page.getByRole("region", { name: "Deletions table" });
      await delTable.waitFor({ timeout: 30_000 });
      const delText = await delTable.innerText();
      expect(delText).toContain(id8);
      expect(delText).toMatch(/Done/);
      expect(delText).toMatch(/1 claim\(s\)/);
      expect(delText).toContain("Observer withdrew consent (synthetic)");
      expect(await axeViolations(page), "axe on Deletions").toEqual([]);
      expect(errors).toEqual([]);
      expect(other.errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await other.ctx.close(); await ctx.close(); }
  });
});

describe("plain language, help and offline drafts (H3)", () => {
  it("offers read-aloud only where this device has a suitable local voice, says when it is approximate, and never uses a network voice", async () => {
    const { ctx, page, errors } = await newPage(browser, 1100, 800);
    try {
      // A stubbed speech engine: a local Hausa voice, a local Nigerian English voice, and a NETWORK Yoruba voice that must be ignored.
      await ctx.addInitScript(() => {
        const voices = [
          { name: "Stub Hausa", lang: "ha-NG", localService: true, default: false, voiceURI: "h" },
          { name: "Stub Nigerian English", lang: "en-NG", localService: true, default: true, voiceURI: "e" },
          { name: "Network Yoruba", lang: "yo-NG", localService: false, default: false, voiceURI: "y" },
        ];
        const w = window as unknown as { __spoken: Array<{ text: string; lang: string; voice: string | undefined }>; __cancels: number };
        w.__spoken = []; w.__cancels = 0;
        const engine = {
          getVoices: () => voices,
          speak: (u: { text: string; lang: string; voice?: { name: string }; onend?: () => void }) => { w.__spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name }); },
          cancel: () => { w.__cancels++; },
          addEventListener: () => undefined, removeEventListener: () => undefined,
        };
        Object.defineProperty(window, "speechSynthesis", { value: engine, configurable: true });
        // A plain utterance class, so the stub's plain voice objects are accepted (a real browser passes real voice objects).
        class StubUtterance { text: string; lang = ""; voice: unknown = null; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(t: string) { this.text = t; } }
        Object.defineProperty(window, "SpeechSynthesisUtterance", { value: StubUtterance, configurable: true });
      });
      await signIn(page, "reviewer@demo.test");
      await page.getByRole("button", { name: "Got it, start" }).click();
      const lang = page.locator(".lang-pick select"); // its label changes with the language, so find it by place
      const intro = page.locator(".screen-intro");

      // English: a Nigerian English voice exists, so Listen is offered and speaks the sentence shown.
      await intro.getByRole("button", { name: "Listen", exact: true }).click();
      const spoken = await page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string; lang: string; voice: string }> }).__spoken);
      expect(spoken.at(-1)).toMatchObject({ lang: "en-NG", voice: "Stub Nigerian English" });
      expect(spoken.at(-1)!.text).toMatch(/See how many of the reports we expected have arrived/);
      await intro.getByRole("button", { name: "Stop" }).click(); // pressing it again stops
      expect(await page.evaluate(() => (window as unknown as { __cancels: number }).__cancels)).toBeGreaterThan(0);

      // Hausa: a native local voice exists.
      await lang.selectOption({ label: "Hausa" });
      await intro.getByRole("button", { name: "Saurara", exact: true }).click();
      expect((await page.evaluate(() => (window as unknown as { __spoken: Array<{ lang: string; voice: string }> }).__spoken)).at(-1)).toMatchObject({ lang: "ha-NG", voice: "Stub Hausa" });

      // Pidgin: only a Nigerian English voice, so the button says the voice is approximate.
      await lang.selectOption({ label: "Naijá (Pidgin)" });
      await intro.getByRole("button", { name: "Listen (voice no too match)" }).waitFor();

      // Yoruba: the only voice is a network voice, so there is no button at all (nothing is sent to a server).
      await lang.selectOption({ label: "Yorùbá" });
      await page.getByRole("heading", { name: "Iye ìròyìn tó dé" }).first().waitFor();
      expect(await intro.getByRole("button", { name: /Gbọ́/ }).count()).toBe(0);

      // Help shows the truth per language, so a missing button is explained.
      await page.getByRole("link", { name: "Ìrànlọ́wọ́" }).click();
      const table = page.getByRole("region", { name: "Kíka ní ohùn lórí ẹ̀rọ yìí" });
      await table.waitFor();
      const text = await table.innerText();
      expect(text).toMatch(/Hausa[\s\S]*Murya ta asali|Hausa[\s\S]*Ohùn àbínibí/);
      expect(text).toMatch(/Stub Hausa/);
      expect(text).not.toMatch(/Network Yoruba/);
      expect(await axeViolations(page), "axe on Help with read-aloud").toEqual([]);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });

  it("plays a recorded clip for an approved fixed sentence even with no device voice, and never for any other text", async () => {
    const { ctx, page, errors } = await newPage(browser, 1100, 800);
    try {
      // A device with no voices at all, and a stubbed Audio that records what it is asked to play.
      await ctx.addInitScript(() => {
        const w = window as unknown as { __played: string[] };
        w.__played = [];
        Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], speak: () => undefined, cancel: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined }, configurable: true });
        class StubAudio { src: string; onended: (() => void) | null = null; onerror: (() => void) | null = null; constructor(s: string) { this.src = s; } play() { w.__played.push(this.src); return Promise.resolve(); } pause() { /* stub */ } }
        Object.defineProperty(window, "Audio", { value: StubAudio, configurable: true });
      });
      // First load: no manifest (404), no voice, so there is no Listen button.
      await signIn(page, "reviewer@demo.test");
      await page.getByRole("button", { name: "Got it, start" }).click();
      const intro = page.locator(".screen-intro");
      await intro.waitFor();
      expect(await intro.getByRole("button", { name: "Listen", exact: true }).count()).toBe(0);

      // Find the exact sentence the intro would read, then publish a manifest that covers ONLY that sentence.
      const sentence = (await intro.locator("p").first().innerText()).trim();
      const { textKey } = await import("../../apps/web/src/audioPlan");
      const file = `audio/en/en-${textKey(sentence)}.mp3`;
      await ctx.route("**/audio/manifest.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ version: 1, generatedAt: "2026-12-01T00:00:00Z", entries: { [`en:${textKey(sentence)}`]: { file, voice: "en-NG-EzinneNeural" } } }) }));
      await page.reload();
      await page.getByRole("button", { name: "Got it, start" }).click().catch(() => undefined);
      const btn = page.locator(".screen-intro").getByRole("button", { name: "Listen", exact: true });
      await btn.waitFor();
      await btn.click();
      expect(await page.evaluate(() => (window as unknown as { __played: string[] }).__played)).toEqual([`/${file}`]);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });

  it("shows a state with too few expected reports as a visible tile with its numbers hidden", async () => {
    const { ctx, page, errors } = await newPage(browser, 1280, 800);
    try {
      // Serve the real coverage answer with one small state added, to prove it is drawn (as a masked tile) and not dropped.
      await page.route("**/api/v1/**/coverage*", async (route) => {
        const res = await route.fetch();
        const j = (await res.json()) as { byState: Array<{ state: string; inPlan: boolean; hidden: boolean; applicable: number | null; received: number | null }> };
        const oyo = j.byState.find((r) => r.state === "Oyo")!;
        Object.assign(oyo, { inPlan: true, hidden: true, applicable: null, received: null });
        await route.fulfill({ response: res, json: j });
      });
      await signIn(page, "reviewer@demo.test");
      await page.getByRole("button", { name: "Got it, start" }).click();
      const tile = page.locator(".statemap li.masked");
      await tile.waitFor({ timeout: 30_000 });
      expect(await tile.isVisible(), "a masked tile must be on screen").toBe(true);
      expect(await tile.locator(".sr-only").innerText()).toMatch(/Oyo: fewer than 5 expected reports, numbers hidden/);
      expect(await tile.innerText()).not.toMatch(/\d\/\d/); // no numbers leak into the tile
      await page.getByText("Show the same figures as a table").click();
      expect(await page.getByRole("region", { name: "Coverage by state" }).getByRole("row", { name: /Oyo/ }).innerText()).toMatch(/hidden/);
      expect(await axeViolations(page), "axe with a masked tile").toEqual([]);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });

  it("shows an observer the report form, the list and My tasks in their language, with the draft notice and no accessibility problems", async () => {
    const { ctx, page, errors } = await newPage(browser, 390, 844);
    try {
      await signIn(page, "contributor@demo.test");
      await page.getByRole("button", { name: "Got it, start" }).click();
      await page.getByRole("combobox", { name: "Language", exact: true }).selectOption({ label: "Yorùbá" });
      await page.getByRole("heading", { name: "Fi ìròyìn ránṣẹ́" }).waitFor(); // the report form
      await page.getByRole("heading", { name: "Àwọn ìròyìn mi" }).waitFor(); // the list
      await page.getByText("Kò tíì sí ìròyìn").or(page.getByRole("columnheader", { name: "Ipò" })).first().waitFor(); // its empty state, or its translated table heading once reports exist
      expect(await axeViolations(page), "axe on the Yorùbá report screen").toEqual([]);
      await page.getByRole("navigation").getByRole("link", { name: "Iṣẹ́ mi" }).click();
      await page.getByRole("heading", { name: "Iṣẹ́ mi" }).waitFor();
      await page.getByText("Kò tíì sí iṣẹ́.").or(page.getByRole("listitem").first()).first().waitFor();
      expect(await axeViolations(page), "axe on My tasks in Yorùbá").toEqual([]);
      const ov = await noHorizontalOverflow(page);
      expect(ov.scrollWidth).toBeLessThanOrEqual(ov.innerWidth);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });

  it("switches the interface to Pidgin, Hausa, Yorùbá or Igbo, says each is an unreviewed draft, keeps the choice, and stays accessible", async () => {
    const { ctx, page, errors } = await newPage(browser, 1024, 800);
    try {
      await signIn(page, "reviewer@demo.test");
      await page.getByRole("button", { name: "Got it, start" }).click();
      for (const [code, label, navWord] of [["pcm", "Naijá (Pidgin)", "How many don show"], ["ha", "Hausa", "Rahotannin da suka iso"], ["yo", "Yorùbá", "Iye ìròyìn tó dé"], ["ig", "Igbo", "Ọnụ ọgụgụ akụkọ ndị bịara"]] as const) {
        await page.getByRole("combobox", { name: /Language|Harshe|Èdè|Asụsụ/ }).selectOption({ label });
        await page.getByRole("navigation").getByRole("link", { name: navWord }).waitFor();
        expect(await page.evaluate(() => document.documentElement.lang)).toBe(code);
        await page.getByRole("note").filter({ hasText: "This translation is a draft" }).waitFor(); // the English wording is always shown next to the draft notice
        expect(await axeViolations(page), `axe in ${code}`).toEqual([]);
      }
      await page.reload();
      await page.getByRole("navigation").getByRole("link", { name: "Ọnụ ọgụgụ akụkọ ndị bịara" }).waitFor(); // the choice survives a reload
      await page.getByRole("combobox", { name: /Asụsụ/ }).selectOption({ label: "English" });
      await page.getByRole("navigation", { name: "Project" }).getByRole("link", { name: "Coverage", exact: true }).waitFor();
      expect(await page.getByRole("note").filter({ hasText: "This translation is a draft" }).count()).toBe(0);
      await page.getByRole("link", { name: "Help" }).click();
      const table = page.getByRole("region", { name: "Language status" });
      await table.waitFor();
      expect(await table.innerText()).toMatch(/Draft, not reviewed/);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });

  it("keeps Coverage, Triage and Help inside the screen on a phone and passes the accessibility checks", async () => {
    for (const width of [390, 600]) {
      const { ctx, page, errors } = await newPage(browser, width, 844);
      try {
        await signIn(page, "reviewer@demo.test");
        await page.getByRole("button", { name: "Got it, start" }).click();
        await page.getByText(/\d+ of 40/).first().waitFor();
        for (const [name, check] of [["Coverage", "axe on Coverage (phone)"], ["Triage", "axe on Triage (phone)"], ["Help", "axe on Help (phone)"]] as const) {
          await page.getByRole("link", { name, exact: true }).click();
          await page.getByRole("heading", { name: name === "Help" ? /Help and plain-language guide/ : name === "Triage" ? /Incident triage/ : /Coverage/ }).first().waitFor({ timeout: 30_000 });
          const ov = await noHorizontalOverflow(page);
          expect(ov.scrollWidth, `${name} overflows at ${width}px`).toBeLessThanOrEqual(ov.innerWidth);
          expect(await axeViolations(page), check).toEqual([]);
        }
        expect(errors).toEqual([]);
      } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
    }
  });

  it("shows a first-run guide, explains terms on request, queues a report while offline and sends it once, and clears drafts on sign-out", async () => {
    const { ctx, page, errors } = await newPage(browser, 390, 844);
    try {
      await signIn(page, "contributor@demo.test");
      // First-run guide for this role; closing it keeps it closed on reload.
      await page.getByRole("heading", { name: /^Welcome\./ }).waitFor();
      expect(await axeViolations(page), "axe with the guide open").toEqual([]);
      await page.getByRole("button", { name: "Got it, start" }).click();
      await page.reload();
      await page.getByRole("heading", { name: "Submit a report" }).waitFor();
      expect(await page.getByRole("heading", { name: /^Welcome\./ }).count()).toBe(0);

      // A word is explained in plain language on request, and closes again.
      await page.getByRole("button", { name: /What does .Pseudonym. mean\?/ }).click();
      await page.getByRole("note").filter({ hasText: "made-up label" }).waitFor();
      expect(await axeViolations(page), "axe with a help tip open").toEqual([]);
      await page.getByRole("button", { name: "Close explanation" }).click();

      // Offline: the report is kept on this device and sent exactly once when the connection returns.
      const text = "At fictional polling unit PU-036, voting opened at 08:30 WAT on 1 December 2026. Offline queue check.";
      await page.getByLabel("Report text").fill(text);
      await ctx.setOffline(true);
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await page.getByText("saved on this device and will be sent when you are back online").first().waitFor();
      expect(await page.evaluate(() => (JSON.parse(localStorage.getItem("eg.queue") ?? "[]") as unknown[]).length)).toBe(1);
      await ctx.setOffline(false);
      await page.waitForFunction(() => localStorage.getItem("eg.queue") === null, undefined, { timeout: 30_000 });
      await page.getByRole("row").filter({ hasText: "contributor" }).first().waitFor({ timeout: 30_000 }).catch(() => undefined);

      // Larger text is a preference that stays on this device, via the Help page.
      await page.getByRole("link", { name: "Help" }).click();
      await page.getByRole("heading", { name: /Help and plain-language guide/ }).waitFor();
      await page.getByLabel("Use larger text").check();
      expect(await page.evaluate(() => document.documentElement.classList.contains("large-text"))).toBe(true);
      expect(await axeViolations(page), "axe on Help with large text").toEqual([]);
      const ov = await noHorizontalOverflow(page);
      expect(ov.scrollWidth).toBeLessThanOrEqual(ov.innerWidth);

      // Sign-out removes drafts and queued reports from this device.
      await page.evaluate(() => { localStorage.setItem("eg.draft", "private words"); });
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
      expect(await page.evaluate(() => [localStorage.getItem("eg.draft"), localStorage.getItem("eg.queue")])).toEqual([null, null]);
      expect(errors).toEqual([]);
    } catch (e) { console.error(await diagnose(page)); throw e; } finally { await ctx.close(); }
  });
});

describe("problem reports reach a named human role and get an answer (R8)", () => {
  it("lets a contributor report a problem, lets a reviewer take and close it with a reason, and shows the answer to the contributor", async () => {
    const a = await newPage(browser, 1280, 800);
    const b = await newPage(browser, 1280, 800);
    try {
      await signIn(a.page, "contributor@demo.test");
      await a.page.getByRole("button", { name: "Got it, start" }).click();
      await a.page.getByRole("link", { name: "Report a problem" }).click();
      await a.page.getByRole("heading", { name: "Report a problem" }).waitFor();
      await a.page.getByLabel("What kind of problem is it?").selectOption("translation");
      await a.page.getByLabel("What happened?").fill("The Hausa guide says reports are proof. E2E-PROBLEM-1");
      expect(await axeViolations(a.page), "axe on Report a problem").toEqual([]);
      await a.page.getByRole("button", { name: "Send to a reviewer" }).click();
      await a.page.getByText("Sent. A reviewer will answer").waitFor();
      await a.page.getByText("Waiting for a reviewer").first().waitFor();

      await signIn(b.page, "reviewer@demo.test");
      await b.page.getByRole("button", { name: "Got it, start" }).click();
      await b.page.getByRole("link", { name: "Report a problem" }).click();
      const item = b.page.getByRole("listitem").filter({ hasText: "E2E-PROBLEM-1" }).first();
      await item.waitFor({ timeout: 30_000 });
      await item.getByRole("button", { name: "I will look at this" }).click();
      await item.getByText("A reviewer is looking at it").waitFor();
      expect(await item.getByRole("button", { name: "Close as answered" }).isDisabled()).toBe(true); // a reason is needed to close
      await item.getByLabel("Reason (needed to close)").fill("Wording fixed in the next draft; reports are never proof.");
      await item.getByRole("button", { name: "Close as answered" }).click();
      await item.getByText("Answered", { exact: true }).waitFor();

      await a.page.reload();
      const mine = a.page.getByRole("listitem").filter({ hasText: "E2E-PROBLEM-1" }).first();
      await mine.getByText("Answered", { exact: true }).waitFor({ timeout: 30_000 });
      expect(await mine.innerText()).toMatch(/Wording fixed in the next draft/);
      expect(await a.page.getByRole("button", { name: "Close as answered" }).count()).toBe(0); // contributors cannot answer
      expect(a.errors).toEqual([]);
      expect(b.errors).toEqual([]);
    } catch (e) { console.error(await diagnose(a.page)); throw e; } finally { await a.ctx.close(); await b.ctx.close(); }
  });
});

