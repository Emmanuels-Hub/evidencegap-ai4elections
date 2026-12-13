import { createHash } from "node:crypto";
import { normaliseState } from "@evidencegap/contracts";

export const MAX_SLOTS = 2000; // slots are written in chunks of 200 before the small final transaction that activates the version

export interface PlanError { row: number; field: string; message: string }

export interface PlanSlot {
  key: string; // stable across plan versions: hash of (location, event, window)
  locationCode: string;
  label: string;
  eventType: string;
  startsAt: string; // UTC ISO
  endsAt: string;
  startMs: number;
  endMs: number;
  applicable: boolean;
  exclusionReason: string | null;
  /** Canonical state name (one of the 36 states or the FCT), when the plan says where the location is. Optional. */
  state?: string | null;
}

const LOCATION_RE = /^[A-Za-z0-9._-]{1,64}$/;
const EVENT_RE = /^[a-z][a-z0-9_]{0,31}$/;
const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseRfc3339(value: unknown): number | null {
  if (typeof value !== "string" || !RFC3339_RE.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

export function slotKey(locationCode: string, eventType: string, startMs: number, endMs: number): string {
  return createHash("sha256").update([locationCode, eventType, startMs, endMs].join("|")).digest("hex").slice(0, 32);
}

/**
 * Validates raw slot rows. Slots are unique by (location, event, start, end). Times must carry an explicit UTC
 * offset (timezones are never guessed). A slot marked not applicable needs a reason. Returns every error found.
 */
export function validatePlan(rows: unknown[]): { errors: PlanError[]; slots: PlanSlot[] } {
  const errors: PlanError[] = [];
  const slots: PlanSlot[] = [];
  const seen = new Map<string, number>();
  if (rows.length === 0) errors.push({ row: 0, field: "slots", message: "Plan has no rows" });
  if (rows.length > MAX_SLOTS) errors.push({ row: 0, field: "slots", message: `Plan has more than ${MAX_SLOTS} rows` });

  rows.slice(0, MAX_SLOTS).forEach((raw, i) => {
    const row = i + 1;
    const before = errors.length;
    const r = (raw ?? {}) as Record<string, unknown>;
    const str = (f: string) => (typeof r[f] === "string" ? (r[f] as string).trim() : "");
    const locationCode = str("locationCode");
    const eventType = str("eventType");
    const label = str("label");
    const reason = str("exclusionReason");
    if (!LOCATION_RE.test(locationCode)) errors.push({ row, field: "locationCode", message: "1-64 chars: letters, digits, . _ -" });
    if (!EVENT_RE.test(eventType)) errors.push({ row, field: "eventType", message: "lowercase letters, digits, underscore; starts with a letter" });
    if (label.length > 120) errors.push({ row, field: "label", message: "max 120 characters" });
    const stateRaw = str("state");
    const state = stateRaw ? normaliseState(stateRaw) : null;
    if (stateRaw && state === null) errors.push({ row, field: "state", message: "not one of the 36 states or the FCT" });
    const startMs = parseRfc3339(r["startsAt"]);
    const endMs = parseRfc3339(r["endsAt"]);
    if (startMs === null) errors.push({ row, field: "startsAt", message: "RFC 3339 time with explicit UTC offset required" });
    if (endMs === null) errors.push({ row, field: "endsAt", message: "RFC 3339 time with explicit UTC offset required" });
    if (startMs !== null && endMs !== null && endMs <= startMs) errors.push({ row, field: "endsAt", message: "must be after startsAt" });
    let applicable = true;
    const a = r["applicable"];
    if (a === false || a === "false" || a === "FALSE") applicable = false;
    else if (!(a === undefined || a === null || a === "" || a === true || a === "true" || a === "TRUE")) errors.push({ row, field: "applicable", message: "must be true or false" });
    if (!applicable && reason.length === 0) errors.push({ row, field: "exclusionReason", message: "required when a slot is not applicable" });
    if (reason.length > 500) errors.push({ row, field: "exclusionReason", message: "max 500 characters" });
    if (errors.length > before || startMs === null || endMs === null) return;

    const key = slotKey(locationCode, eventType, startMs, endMs);
    const first = seen.get(key);
    if (first !== undefined) { errors.push({ row, field: "locationCode", message: `duplicate of row ${first} (same location, event and window)` }); return; }
    seen.set(key, row);
    slots.push({
      key, locationCode, label: label || locationCode, eventType, startsAt: new Date(startMs).toISOString(), endsAt: new Date(endMs).toISOString(),
      startMs, endMs, applicable, exclusionReason: applicable ? null : reason, state,
    });
  });
  return { errors, slots };
}

const CSV_COLUMNS = ["locationCode", "label", "eventType", "startsAt", "endsAt", "applicable", "exclusionReason", "state"];

/** Minimal RFC 4180 CSV reader (quotes, escaped quotes, CRLF). Header row required; unknown columns are rejected. */
export function parsePlanCsv(text: string): { rows: Array<Record<string, string>>; errors: PlanError[] } {
  const records: string[][] = [];
  let field = "", rec: string[] = [], inQ = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // strip a UTF-8 BOM
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQ) {
      if (c === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else inQ = false; } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { rec.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; rec.push(field); field = ""; if (rec.some((x) => x.trim() !== "")) records.push(rec); rec = []; }
    else field += c;
  }
  rec.push(field);
  if (rec.some((x) => x.trim() !== "")) records.push(rec);
  const errors: PlanError[] = [];
  if (inQ) errors.push({ row: 0, field: "csv", message: "unterminated quoted field" });
  const header = (records.shift() ?? []).map((h) => h.trim());
  for (const h of header) if (!CSV_COLUMNS.includes(h)) errors.push({ row: 0, field: h || "header", message: `unknown column (allowed: ${CSV_COLUMNS.join(", ")})` });
  for (const req of ["locationCode", "eventType", "startsAt", "endsAt"]) if (!header.includes(req)) errors.push({ row: 0, field: req, message: "required column missing" });
  const rows = records.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
  return { rows, errors };
}
