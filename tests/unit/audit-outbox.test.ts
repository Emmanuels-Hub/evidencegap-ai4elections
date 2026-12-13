import { describe, expect, it } from "vitest";
import { verifyChain, canonicalJson, GENESIS_HASH, type AuditEventInput } from "@evidencegap/domain";
import { appendAuditEvent, enqueueOutboxJob, auditEventPath, outboxPath, type Tx } from "../../apps/functions/src/services/transactional";

function memTx(store: Map<string, Record<string, unknown>>): Tx {
  return { get: async (p) => store.get(p) ?? null, set: (p, d) => { store.set(p, d); }, delete: (p) => { store.delete(p); } };
}
const scope = { orgId: "o1", projectId: "p1" };
const NOW = "2026-11-12T00:00:00Z";

describe("audit chain", () => {
  it("assigns consecutive sequences and links hashes", async () => {
    const store = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < 3; i++) await appendAuditEvent(memTx(store), scope, { actorId: "u1", action: "evidence.create", entityId: "e" + i }, NOW);
    const events = [1, 2, 3].map((n) => store.get(auditEventPath(scope, n))) as unknown as Array<AuditEventInput & { prevHash: string; eventHash: string }>;
    expect(events[0]!.prevHash).toBe(GENESIS_HASH);
    expect(events[1]!.prevHash).toBe(events[0]!.eventHash);
    expect(verifyChain(events)).toEqual({ ok: true });
  });
  it("detects tampering and gaps", async () => {
    const store = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < 3; i++) await appendAuditEvent(memTx(store), scope, { actorId: null, action: "a", entityId: "e" + i }, NOW);
    const get = (n: number) => ({ ...store.get(auditEventPath(scope, n)) }) as unknown as AuditEventInput & { prevHash: string; eventHash: string };
    const edited = [get(1), { ...get(2), entityId: "forged" }, get(3)];
    expect(verifyChain(edited)).toEqual({ ok: false, brokenAt: 2 });
    expect(verifyChain([get(1), get(3)])).toEqual({ ok: false, brokenAt: 3 });
  });
  it("canonical JSON is key-order independent", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } })).toBe(canonicalJson({ a: { c: [1, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  });
});

describe("outbox", () => {
  it("dedupes on key and stores resource IDs only", async () => {
    const store = new Map<string, Record<string, unknown>>();
    const req = { dedupeKey: "extract-rev1", type: "extract", resourceIds: { revisionId: "rev1" } };
    expect(await enqueueOutboxJob(memTx(store), scope, req, NOW)).toBe(true);
    expect(await enqueueOutboxJob(memTx(store), scope, req, NOW)).toBe(false);
    expect(store.get(outboxPath(scope, "extract-rev1"))).toMatchObject({ status: "queued", attempts: 0, orgId: "o1", projectId: "p1" });
    expect([...store.keys()].filter((k) => k.includes("outbox_jobs"))).toHaveLength(1);
  });
  it("rejects path-like dedupe keys", async () => {
    await expect(enqueueOutboxJob(memTx(new Map()), scope, { dedupeKey: "../x", type: "t", resourceIds: {} }, NOW)).rejects.toThrow();
  });
});
