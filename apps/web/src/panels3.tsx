import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCheck, GitCompareArrows } from "lucide-react";
import type { Relationship, Role, Task, EvidenceDetail } from "@evidencegap/contracts";
import { ApiError, analyseRelationships, createTask, listAssignable, listRelationships, listTasks, patchTask, reviewRelationship, setEligibility } from "./api";
import { poll } from "./poll";
import { atLeast } from "./panels";
import { useI18n } from "./i18n";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");
const KIND_LABEL: Record<Relationship["kind"], string> = {
  possible_duplicate: "Possible duplicate wording",
  shared_origin: "Similar wording (origin unknown)",
  possible_contradiction: "Possible contradiction",
  corroborates: "Agreeing report (not independence)",
};

function RelationshipCard({ r, canReview, onDone, onTask }: { r: Relationship; canReview: boolean; onDone: () => void; onTask: (r: Relationship) => void }) {
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const decide = (decision: "accepted" | "rejected") => {
    setMsg(null);
    reviewRelationship(r.id, { decision, expectedVersion: r.version, ...(reason.trim() ? { reason: reason.trim() } : {}) }).then(onDone).catch((e) => setMsg(errText(e)));
  };
  return (
    <li>
      <strong>{KIND_LABEL[r.kind]}</strong> · {r.state}
      {r.stale ? " · STALE (a cited claim or its evidence changed)" : ""}
      {r.similarity !== null && <> · wording overlap {r.similarity} (a ranking signal, not a probability)</>}
      <p style={{ margin: "4px 0" }}>{r.reason}</p>
      <blockquote style={{ margin: "4px 0" }}>A: {r.leftQuote}</blockquote>
      <blockquote style={{ margin: "4px 0" }}>B: {r.rightQuote}</blockquote>
      {r.decidedBy && <div>Decision by {r.decidedBy.slice(0, 8)}{r.decisionReason ? `: ${r.decisionReason}` : ""}</div>}
      {canReview && !r.stale && (
        <div>
          <label>Reason <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>{" "}
          <button onClick={() => decide("accepted")}>Accept as a fair description</button>{" "}
          <button onClick={() => decide("rejected")}>Reject</button>{" "}
        </div>
      )}
      <button onClick={() => onTask(r)}>Create verification task</button>
      {msg && <p role="alert">{msg}</p>}
    </li>
  );
}

/** Relationship suggestions (analyst+ see, reviewer+ decide). Accepting never certifies independence or truth. */
export function RelationshipsPanel({ role, onTask }: { role: Role; onTask: (r: Relationship) => void }) {
  const [items, setItems] = useState<Relationship[] | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const load = useCallback(() => { listRelationships().then((r) => { setItems(r.items); setNote(r.note); }).catch((e) => setMsg(errText(e))); }, []);
  useEffect(() => { load(); }, [load]);
  function analyse() {
    setMsg(null);
    analyseRelationships(key.current)
      .then(() => { key.current = crypto.randomUUID(); setMsg("Analysis queued; results appear in a few seconds."); setTimeout(load, 4000); setTimeout(load, 9000); })
      .catch((e) => setMsg(errText(e)));
  }
  return (
    <section aria-label="Related reports">
      <h2><GitCompareArrows size={22} aria-hidden="true" className="text-brand" />Related reports</h2>
      <p style={{ fontSize: 13 }}>{note}</p>
      <button onClick={analyse}>Find related reports</button>{" "}
      {msg && <span role="status">{msg}</span>}
      {items && items.length === 0 && <p>No suggestions. Confirm claims first, then run the analysis.</p>}
      <ul className="cards">
        {(items ?? []).map((r) => <RelationshipCard key={r.id + r.version} r={r} canReview={atLeast(role, "reviewer")} onDone={load} onTask={onTask} />)}
      </ul>
    </section>
  );
}

function TaskCard({ t, role, onDone, names }: { t: Task; role: Role; onDone: () => void; names: Record<string, string> }) {
  const { t: tr } = useI18n();
  const [resolution, setResolution] = useState(t.resolution ?? "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const act = (b: Omit<Parameters<typeof patchTask>[1], "expectedVersion">) => {
    setMsg(null);
    patchTask(t.id, { expectedVersion: t.version, ...b }).then(onDone).catch((e) => setMsg(errText(e)));
  };
  const analyst = atLeast(role, "analyst");
  const reviewer = atLeast(role, "reviewer");
  const open = t.status === "open" || t.status === "in_progress" || t.status === "resolution_pending";
  return (
    <li>
      <strong>{t.title}</strong> · {tr(`task.status.${t.status}`)}
      {t.dueAt ? ` · due ${new Date(t.dueAt).toLocaleDateString()}` : ""}
      {t.assigneeId ? <> · {tr("task.assignedTo", { name: names[t.assigneeId] ?? t.assigneeId.slice(0, 8) })}</> : <> · {tr("task.unassigned")}</>}
      {t.description && <p style={{ margin: "4px 0" }}>{t.description}</p>}
      {t.resolution && <p style={{ margin: "4px 0" }}>{tr("task.resolution", { text: t.resolution })}</p>}
      {t.evidenceIds.length > 0 && <div style={{ fontSize: 13 }}>{tr("task.linked", { ids: t.evidenceIds.map((e) => e.slice(0, 8)).join(", ") })}</div>}
      {open && (
        <div>
          {t.status === "open" && <button onClick={() => act({ status: "in_progress" })}>{tr("task.start")}</button>}{" "}
          <label>{tr("task.resolutionField")} <input value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={2000} style={{ width: 280 }} /></label>{" "}
          {t.status !== "resolution_pending" && <button onClick={() => act({ status: "resolution_pending", resolution })}>{tr("task.submitResolution")}</button>}{" "}
          {reviewer && <button onClick={() => act({ status: "resolved", ...(resolution ? { resolution } : {}) })}>Mark resolved</button>}
          {analyst && (
            <div>
              <label>Reason (for cancel or return) <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>{" "}
              {reviewer && t.status === "resolution_pending" && <button onClick={() => act({ status: "in_progress", reason })}>Return to in progress</button>}{" "}
              <button onClick={() => act({ status: "cancelled", reason })}>Cancel task</button>
            </div>
          )}
        </div>
      )}
      {t.status === "resolved" && analyst && (
        <div>
          <label>Reason to reopen <input value={reason} onChange={(e) => setReason(e.target.value)} /></label>{" "}
          <button onClick={() => act({ status: "open", reason })}>Reopen</button>
        </div>
      )}
      {msg && <p role="alert">{msg}</p>}
    </li>
  );
}

/** Verification tasks. Contributors see only tasks assigned to them; analyst+ create and manage. */
export function TasksPanel({ role, prefill, onPrefillUsed }: { role: Role; prefill: Relationship | null; onPrefillUsed: () => void }) {
  const { t: tr } = useI18n();
  const [items, setItems] = useState<Task[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [people, setPeople] = useState<Array<{ id: string; label: string; role: string }>>([]);
  useEffect(() => { if (atLeast(role, "analyst")) listAssignable().then(setPeople).catch(() => setPeople([])); }, [role]);
  const names = Object.fromEntries(people.map((p) => [p.id, p.label]));
  const [msg, setMsg] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const load = useCallback(() => { listTasks().then((r) => { setItems(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); return poll(load, 15000); }, [load]);
  useEffect(() => { if (prefill) setTitle(`Verify: ${prefill.kind.replace(/_/g, " ")} between two reports`); }, [prefill]);
  function submit() {
    setMsg(null);
    createTask({
      title,
      ...(assignee.trim() ? { assigneeId: assignee.trim() } : {}),
      ...(prefill ? { relationshipId: prefill.id, evidenceIds: [prefill.leftEvidenceId, prefill.rightEvidenceId] } : {}),
    }, key.current)
      .then(() => { key.current = crypto.randomUUID(); setTitle(""); setAssignee(""); onPrefillUsed(); setMsg(tr("tasks.created")); load(); })
      .catch((e) => setMsg(errText(e)));
  }
  return (
    <section aria-label="Verification tasks" className="workbench">
      <h2><ClipboardCheck size={22} aria-hidden="true" className="text-brand" />{atLeast(role, "analyst") ? tr("nav.tasks") : tr("nav.tasks.contributor")}</h2>
      {err && <p role="alert">{err}</p>}
      {atLeast(role, "analyst") && (
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="fields">
          <label>{tr("tasks.field.title")} <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></label>{" "}
          <label>{tr("tasks.assign")}
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">{tr("tasks.unassigned")}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.role})</option>)}
            </select>
          </label>{" "}
          <button type="submit">{tr("tasks.create")}{prefill ? " from suggestion" : ""}</button>
          {msg && <span role="status"> {msg}</span>}
        </form>
      )}
      {items && items.length === 0 && <p className="empty">{tr("tasks.empty")}</p>}
      <ul className="cards">{(items ?? []).map((t) => <TaskCard key={t.id + t.version} t={t} role={role} onDone={load} names={names} />)}</ul>
    </section>
  );
}

/** Reviewer controls to exclude, restore or withdraw an evidence item, with a mandatory reason. */
export function EligibilityControls({ evidence, role, onChanged }: { evidence: EvidenceDetail; role: Role; onChanged: () => void }) {
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  if (!atLeast(role, "reviewer") || evidence.eligibility === "withdrawn") return null;
  const go = (eligibility: "active" | "excluded" | "withdrawn") => {
    setMsg(null);
    setEligibility(evidence.id, { eligibility, reason, expectedVersion: evidence.version }).then(() => { setReason(""); onChanged(); }).catch((e) => setMsg(errText(e)));
  };
  return (
    <section aria-label="Eligibility">
      <h3>Eligibility ({evidence.eligibility})</h3>
      <label>Reason <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>{" "}
      {evidence.eligibility === "active" && <button onClick={() => go("excluded")}>Exclude</button>}
      {evidence.eligibility === "excluded" && <button onClick={() => go("active")}>Restore</button>}{" "}
      <button onClick={() => go("withdrawn")}>Withdraw (cannot be undone)</button>
      <p style={{ fontSize: 13 }}>Excluded or withdrawn evidence stops counting toward coverage and its related suggestions become stale.</p>
      {msg && <p role="alert">{msg}</p>}
    </section>
  );
}
