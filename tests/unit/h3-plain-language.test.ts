import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { GLOSSARY } from "../../apps/web/src/glossary";
import { clearDeviceDrafts, dequeue, enqueue, flushQueue, loadDraft, loadQueue, saveDraft } from "../../apps/web/src/drafts";

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(), key: () => null, length: 0,
} as Storage;
beforeEach(() => store.clear());

describe("plain-language glossary", () => {
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const sentences = (s: string) => s.split(/(?<=[.!?])\s+/).filter(Boolean);
  it("keeps every explanation short: sentences of at most 25 words and entries of at most 45 words", () => {
    for (const [key, g] of Object.entries(GLOSSARY)) {
      expect(g.term.length, key).toBeGreaterThan(0);
      expect(words(g.short), `${key} length`).toBeLessThanOrEqual(45);
      for (const sentence of sentences(g.short)) expect(words(sentence), `${key}: ${sentence}`).toBeLessThanOrEqual(25);
    }
  });
  it("every help tip used in the interface has a glossary entry", () => {
    const dir = "apps/web/src";
    const used = new Set<string>();
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".tsx"))) for (const m of readFileSync(`${dir}/${f}`, "utf8").matchAll(/(?:InfoTip|Term) term="([a-z_]+)"/g)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(3);
    for (const k of used) expect(GLOSSARY[k], `missing glossary entry: ${k}`).toBeDefined();
  });
  it("never claims that confirming, supporting or a missing report proves anything", () => {
    const all = Object.values(GLOSSARY).map((g) => g.short).join(" ").toLowerCase();
    expect(GLOSSARY["confirmed"]!.short).toMatch(/does not mean the report is true/i);
    expect(GLOSSARY["unknown"]!.short).toMatch(/not proof/i);
    expect(all).not.toMatch(/\b(proves|verified as true|guilty|fraud)\b/);
  });
});

describe("drafts and the offline queue (kept on this device only)", () => {
  it("keeps an unsent draft and clears it when empty", () => {
    saveDraft("I saw a long queue");
    expect(loadDraft()).toBe("I saw a long queue");
    saveDraft("");
    expect(loadDraft()).toBe("");
  });
  it("sends queued reports in order, removes each only after the server accepted it, and stops at the first failure", async () => {
    enqueue({ key: "k1", text: "one", pseudonym: "p", originKind: "observer_report" });
    enqueue({ key: "k2", text: "two", pseudonym: "p", originKind: "observer_report" });
    enqueue({ key: "k3", text: "three", pseudonym: "p", originKind: "observer_report" });
    const sentKeys: string[] = [];
    const n = await flushQueue(async (r) => { if (r.key === "k2") throw new Error("offline"); sentKeys.push(r.key); });
    expect(n).toBe(1);
    expect(sentKeys).toEqual(["k1"]);
    expect(loadQueue().map((x) => x.key)).toEqual(["k2", "k3"]); // nothing lost, nothing skipped
    expect(await flushQueue(async (r) => { sentKeys.push(r.key); })).toBe(2);
    expect(sentKeys).toEqual(["k1", "k2", "k3"]);
    expect(loadQueue()).toEqual([]);
  });
  it("re-queueing the same key replaces it instead of duplicating, and junk in storage is ignored", () => {
    enqueue({ key: "k1", text: "a", pseudonym: "p", originKind: "other" });
    enqueue({ key: "k1", text: "b", pseudonym: "p", originKind: "other" });
    expect(loadQueue()).toHaveLength(1);
    expect(loadQueue()[0]!.text).toBe("b");
    store.set("eg.queue", "{not json");
    expect(loadQueue()).toEqual([]);
    dequeue("k1");
  });
  it("sign-out removes the draft and every queued report", () => {
    saveDraft("private text");
    enqueue({ key: "k1", text: "private", pseudonym: "p", originKind: "other" });
    clearDeviceDrafts();
    expect(loadDraft()).toBe("");
    expect(loadQueue()).toEqual([]);
    expect([...store.keys()].filter((k) => k.startsWith("eg.draft") || k.startsWith("eg.queue"))).toEqual([]);
  });
});
