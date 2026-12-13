import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollText } from "lucide-react";
import type { Assessment, AuditListResponse, ExportRecord } from "@evidencegap/contracts";
import { poll } from "./poll";
import { ApiError, downloadExport, listAudit, listExports, requestExport } from "./api";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");

const STATUS: Record<ExportRecord["status"], string> = {
  queued: "Queued", building: "Building…", ready: "Ready", failed: "Failed", invalidated: "Invalidated",
};

/** Reviewer-only export controls for one assessment. Disabled controls always say why. */
export function ExportControls({ a }: { a: Assessment }) {
  const [items, setItems] = useState<ExportRecord[] | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const keys = useRef<Record<string, string>>({});
  const [needAck, setNeedAck] = useState(false);
  const [ack, setAck] = useState(false);
  const load = useCallback(() => { listExports(a.id).then(setItems).catch((e) => setMsg({ kind: "error", text: errText(e) })); }, [a.id]);
  useEffect(() => {
    load();
    const busy = items?.some((x) => x.status === "queued" || x.status === "building");
    return poll(load, busy ? 2500 : 10000);
  }, [load, items?.some((x) => x.status === "queued" || x.status === "building")]);

  const decided = a.reviewState === "accepted" || a.reviewState === "revised";
  const why = !decided ? "Export is available after a reviewer accepts or revises this assessment."
    : a.freshness !== "fresh" ? `Export is unavailable because this assessment is ${a.freshness}. Run a new assessment and have it reviewed.` : null;

  const start = (format: "markdown" | "json") => {
    setMsg(null);
    // One key per (assessment, decision version, format): a double click replays instead of creating a second export.
    const k = `${a.id}:${a.reviewVersion}:${format}`;
    keys.current[k] ??= crypto.randomUUID();
    requestExport(a.id, format, a.reviewVersion, keys.current[k]!, ack).then(() => { setMsg({ kind: "ok", text: "Export queued." }); load(); }).catch((e) => {
      if (e instanceof ApiError && e.message.startsWith("PERSONAL_DATA:")) { setNeedAck(true); setMsg({ kind: "error", text: e.message.replace("PERSONAL_DATA: ", "") }); } else setMsg({ kind: "error", text: errText(e) });
    });
  };
  const download = (x: ExportRecord) => {
    setMsg(null);
    downloadExport(x.id).then(({ blob, filename }) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMsg({ kind: "ok", text: `Downloaded ${filename}. A downloaded copy cannot be recalled if its sources change later.` });
      load();
    }).catch((e) => { setMsg({ kind: "error", text: errText(e) }); load(); });
  };

  return (
    <section aria-label="Export">
      <h4>Reviewed export</h4>
      <p className="small">Exports include the snapshot ID, validation status, coverage denominator, cited excerpts and limitations. They are checked against the current decision and sources at request, during the build and at every download.</p>
      {needAck && (
        <label className="ack"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I have checked the excerpts. Nothing in them is an unverified accusation against a named person, and I accept responsibility for sharing any contact details.</label>
      )}
      <button onClick={() => start("markdown")} disabled={why !== null} aria-describedby={why ? `why-${a.id}` : undefined}>Export Markdown</button>
      <button onClick={() => start("json")} disabled={why !== null} aria-describedby={why ? `why-${a.id}` : undefined}>Export JSON</button>
      {why && <p id={`why-${a.id}`} className="small">{why}</p>}
      {msg && <p role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p>}
      {items && items.length > 0 && (
        <ul className="plain">
          {items.map((x) => (
            <li key={x.id}>
              {x.format === "markdown" ? "Markdown" : "JSON"} · decision v{x.decisionVersion} · <strong>{STATUS[x.status]}</strong>
              {x.status === "invalidated" && <> — {x.invalidationReason}</>}
              {x.status === "failed" && <> — {x.errorCode}</>}{" "}
              {x.downloadable && <button onClick={() => download(x)}>Download {x.format === "markdown" ? "Markdown" : "JSON"}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Chronological safe metadata for reviewers: actor, action and entity, with explicit timezones. No evidence text. */
export function AuditPanel() {
  const [pages, setPages] = useState<AuditListResponse["items"]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback((cursor?: string) => {
    setState("loading");
    listAudit(50, cursor).then((r) => { setPages((p) => (cursor ? [...p, ...r.items] : r.items)); setNext(r.next_cursor); setState("ready"); }).catch((e) => { setErr(errText(e)); setState("error"); });
  }, []);
  useEffect(() => { load(); }, [load]);
  const fmt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "long" }) // "long" includes the timezone name;
  return (
    <section aria-label="Audit trail">
      <h2><ScrollText size={22} aria-hidden="true" className="text-brand" />Audit trail</h2>
      <p className="small">Metadata only: actor, action, entity and time. Evidence text, draft wording and tokens are never recorded here. The hash chain is tamper-evident, not tamper-proof against a fully privileged administrator.</p>
      {state === "error" && <div role="alert">{err} <button onClick={() => load()}>Retry</button></div>}
      {state === "loading" && pages.length === 0 && <p role="status">Loading audit trail…</p>}
      {pages.length > 0 && (
        <div className="scroll" role="region" aria-label="Audit events table" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">#</th><th scope="col">Time</th><th scope="col">Action</th><th scope="col">Actor</th><th scope="col">Entity</th></tr></thead>
            <tbody>
              {pages.map((e) => <tr key={e.sequence}><td>{e.sequence}</td><td>{fmt(e.at)}</td><td>{e.action}</td><td>{e.actorId ? e.actorId.slice(0, 8) : "system"}</td><td>{e.entityId.slice(0, 8)}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
      {next && <p><button onClick={() => load(next)} disabled={state === "loading"}>Show more</button></p>}
    </section>
  );
}
