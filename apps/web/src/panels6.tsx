import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { DeletionView, EvidenceDetail, Role } from "@evidencegap/contracts";
import { ApiError, deleteEvidence, listDeletions } from "./api";
import { poll } from "./poll";
import { atLeast } from "./panels";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");
export const phraseFor = (id: string) => `DELETE ${id.slice(0, 8)}`;

/** Admin-only permanent deletion with a typed confirmation. Irreversible: the control says exactly what happens. */
export function DeleteControls({ evidence, role, onRequested }: { evidence: EvidenceDetail; role: Role; onRequested: () => void }) {
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  if (!atLeast(role, "admin") || evidence.eligibility === "deletion_pending" || evidence.eligibility === "deleted") return null;
  const phrase = phraseFor(evidence.id);
  const ready = reason.trim().length > 0 && typed === phrase;
  return (
    <section aria-label="Permanent deletion">
      <details>
        <summary>Delete permanently…</summary>
        <p>
          This cannot be undone. The original file, the extracted text, every claim and relationship made from it and all excerpts copied into
          assessments and exports are removed. Assessments and exports that cited it become invalid; only a minimal record (IDs, checksum, times,
          your reason) is kept. It is hidden immediately and the removal then runs in the background.
        </p>
        <form onSubmit={(e) => {
          e.preventDefault(); setMsg(null);
          deleteEvidence(evidence.id, { reason: reason.trim(), expectedVersion: evidence.version, confirmation: typed }).then(() => { setReason(""); setTyped(""); onRequested(); }).catch((er) => setMsg(errText(er)));
        }}>
          <label>Reason for deletion <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required /></label>
          <label>Type <strong>{phrase}</strong> to confirm <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-describedby={ready ? undefined : "del-hint"} /></label>
          <div>
            <button type="submit" className="danger" disabled={!ready} aria-describedby={ready ? undefined : "del-hint"}>Delete permanently</button>
            {!ready && <span id="del-hint" className="small muted"> Enter a reason and type the confirmation exactly to enable this button.</span>}
          </div>
        </form>
        {msg && <p role="alert">{msg}</p>}
      </details>
    </section>
  );
}

const STATUS: Record<DeletionView["status"], string> = { queued: "Queued", running: "Removing…", done: "Done", failed: "Failed (evidence stays hidden)" };

/** Admin view of deletion requests and what each purge removed. */
export function DeletionsPanel() {
  const [items, setItems] = useState<DeletionView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => { listDeletions().then((r) => { setItems(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); return poll(load, 8000); }, [load]);
  const fmt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "long" });
  return (
    <section aria-label="Deletions">
      <h2><Trash2 size={22} aria-hidden="true" className="text-brand" />Deletions</h2>
      <p className="small">Permanent deletions and what each one removed. The ledger kept for restores holds only IDs, the content checksum, times, the requester and your reason: never text, names or excerpts.</p>
      {err && <div role="alert">{err} <button onClick={load}>Retry</button></div>}
      {!items && !err && <p role="status">Loading deletions…</p>}
      {items && items.length === 0 && <p className="empty">No deletions have been requested.</p>}
      {items && items.length > 0 && (
        <div className="scroll" role="region" aria-label="Deletions table" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Requested</th><th scope="col">Evidence</th><th scope="col">Status</th><th scope="col">Removed</th><th scope="col">Reason</th></tr></thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id}>
                  <td>{fmt(d.requestedAt)}</td><td>{d.evidenceId.slice(0, 8)}</td><td>{STATUS[d.status]}</td>
                  <td>{d.counts ? `${d.counts.claims} claim(s), ${d.counts.relationships} relationship(s), ${d.counts.assessmentsRedacted} assessment(s) redacted, ${d.counts.exportsPurged} export(s), ${d.counts.blobsDeleted} file(s)` : "—"}</td>
                  <td>{d.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
