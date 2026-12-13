import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** WCAG 2.x relative luminance and contrast ratio. */
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

const css = readFileSync("apps/web/src/styles.css", "utf8");
const vars = Object.fromEntries([...css.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)].map((m) => [m[1]!, m[2]!]));

describe("colour contrast of the stylesheet tokens (WCAG 2.2 AA; verified, not assumed)", () => {
  const text: Array<[string, string, string]> = [
    ["text on canvas", "text", "canvas"], ["text on surface", "text", "surface"],
    ["muted text on surface", "muted", "surface"], ["muted text on canvas", "muted", "canvas"],
    ["link on surface", "link", "surface"], ["link on canvas", "link", "canvas"],
    ["primary button text", "primary-text", "primary"], ["navigation text on navy", "nav-text", "nav"],
    ["navy text on active nav item", "nav", "nav-text"],
    ["banner text on warning fill", "warning-text", "warning-bg"], ["alert text on conflict fill", "conflict-text", "conflict-bg"],
    ["supported badge text", "support-text", "support-bg"], ["info chip text", "info-text", "info-bg"], ["muted navigation text on navy", "nav-muted", "nav"], ["text on source paper", "text", "paper"], ["muted text on source paper", "muted", "paper"], ["link on info fill", "link", "info-bg"], ["text on the screen intro band", "text", "info-bg"], ["muted text on disabled button", "muted", "canvas"],
  ];
  for (const [name, fg, bg] of text) {
    it(`${name} is at least 4.5:1`, () => {
      expect(vars[fg], `--${fg} defined`).toBeDefined();
      expect(vars[bg], `--${bg} defined`).toBeDefined();
      expect(ratio(vars[fg]!, vars[bg]!)).toBeGreaterThanOrEqual(4.5);
    });
  }
  for (const bg of ["surface", "canvas", "nav", "warning-bg", "conflict-bg", "support-bg"]) {
    it(`the focus ring is at least 3:1 against ${bg} (non-text contrast)`, () => {
      const against = bg === "nav" ? vars["nav-text"]! : vars["focus"]!; // on the navy sidebar the ring switches to white
      expect(ratio(against, vars[bg]!)).toBeGreaterThanOrEqual(3);
    });
  }
  it("the primary button fill and control borders are at least 3:1 against their surroundings", () => {
    expect(ratio(vars["primary"]!, vars["surface"]!)).toBeGreaterThanOrEqual(3);
    expect(ratio(vars["muted"]!, vars["surface"]!)).toBeGreaterThanOrEqual(3);
  });
  it("the stylesheet respects reduced motion and defines a visible focus style and 44px targets", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:focus-visible\s*{[^}]*outline:\s*3px/);
    expect(css).toMatch(/button\s*{[^}]*min-height:\s*44px/);
  });
});
