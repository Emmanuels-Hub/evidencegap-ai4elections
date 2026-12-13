import { useEffect, useState } from "react";

/**
 * Drafts and an offline queue kept ONLY in this browser (localStorage). Report text can be sensitive, so: it is saved only for
 * the text the person is typing or has submitted while offline, it is removed as soon as it is sent, and all of it is removed on
 * sign-out. Nothing here leaves the device except through the normal submit call, which carries the same Idempotency-Key, so a
 * retry can never create a second report. Files are not queued.
 */
const DRAFT_KEY = "eg.draft";
const QUEUE_KEY = "eg.queue";

export interface QueuedReport { key: string; text: string; pseudonym: string; originKind: string; reportLanguage?: string }

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage unavailable: nothing is kept */ } };

export const loadDraft = (): string => read(DRAFT_KEY) ?? "";
export const saveDraft = (text: string) => write(DRAFT_KEY, text.length ? text : null);

export function loadQueue(): QueuedReport[] {
  try { const v = JSON.parse(read(QUEUE_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => x && typeof x.key === "string" && typeof x.text === "string") : []; } catch { return []; }
}
const saveQueue = (q: QueuedReport[]) => write(QUEUE_KEY, q.length ? JSON.stringify(q) : null);
export const enqueue = (r: QueuedReport) => saveQueue([...loadQueue().filter((x) => x.key !== r.key), r]);
export const dequeue = (key: string) => saveQueue(loadQueue().filter((x) => x.key !== key));
export const queueLength = () => loadQueue().length;
export function clearDeviceDrafts() { write(DRAFT_KEY, null); write(QUEUE_KEY, null); }

/** Sends queued reports one at a time. A report leaves the queue only after the server accepted it (or recognised it as a duplicate). */
export async function flushQueue(send: (r: QueuedReport) => Promise<unknown>): Promise<number> {
  let sent = 0;
  for (const r of loadQueue()) {
    try { await send(r); dequeue(r.key); sent++; } catch { break; } // still offline or the server refused: keep it and stop
  }
  return sent;
}

export function useOnline(): boolean {
  const [on, setOn] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    addEventListener("online", up); addEventListener("offline", down);
    return () => { removeEventListener("online", up); removeEventListener("offline", down); };
  }, []);
  return on;
}
