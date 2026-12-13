import { useCallback, useEffect, useState } from "react";
import { Users } from "lucide-react";
import type { Member, Role } from "@evidencegap/contracts";
import { ApiError, addMember, changeMemberRole, listMembers, revokeMember } from "./api";

const errText = (e: unknown) => (e instanceof ApiError ? `${e.message} (${e.status})` : "Network error");
const ROLE_LABEL: Record<Role, string> = { contributor: "Contributor", analyst: "Analyst", reviewer: "Reviewer", admin: "Admin" };
const ROLES: Role[] = ["contributor", "analyst", "reviewer", "admin"];

/** Admin-only membership management. Changes take effect on the user's next request; a project must keep one active admin. */
export function MembersPanel() {
  const [items, setItems] = useState<Member[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("contributor");
  const [confirming, setConfirming] = useState<string | null>(null);
  const load = useCallback(() => { listMembers().then((r) => { setItems(r); setErr(null); }).catch((e) => setErr(errText(e))); }, []);
  useEffect(() => { load(); }, [load]);

  const run = (p: Promise<unknown>, ok: string, onOk?: () => void) => {
    setMsg(null);
    p.then(() => { setMsg({ kind: "ok", text: ok }); setConfirming(null); onOk?.(); load(); }).catch((e) => { setMsg({ kind: "error", text: errText(e) }); load(); });
  };

  return (
    <section aria-label="Members" className="workbench">
      <h2><Users size={22} aria-hidden="true" className="text-brand" />Members</h2>
      <p className="small">Roles are cumulative: a reviewer can do everything an analyst can, and so on. Contributors see only their own submissions and tasks. People need an account before they can be added.</p>
      <form onSubmit={(e) => { e.preventDefault(); run(addMember(email, role), `Added ${email.trim().toLowerCase()} as ${ROLE_LABEL[role]}.`, () => setEmail("")); }} className="fields">
        <label>Email address<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></label>
        <label>Role
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
        </label>
        <div><button type="submit">Add member</button></div>
      </form>
      {msg && <p role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p>}
      {err && <div role="alert">{err} <button onClick={load}>Retry</button></div>}
      {!items && !err && <p role="status">Loading members…</p>}
      {items && (
        <div className="scroll" role="region" aria-label="Members table" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {items.map((m) => {
                const who = m.email ?? `user ${m.uid.slice(0, 8)}`;
                return (
                  <tr key={m.uid}>
                    <td>{who}</td>
                    <td>
                      <label className="sr-only" htmlFor={`role-${m.uid}`}>Role for {who}</label>
                      <select id={`role-${m.uid}`} value={m.role} disabled={!m.active} onChange={(e) => run(changeMemberRole(m.uid, e.target.value as Role, m.version), `Changed ${who} to ${ROLE_LABEL[e.target.value as Role]}.`)}>
                        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                    </td>
                    <td>{m.active ? "Active" : "Revoked"}</td>
                    <td>
                      {m.active && confirming !== m.uid && <button onClick={() => setConfirming(m.uid)}>Revoke access</button>}
                      {m.active && confirming === m.uid && (
                        <>
                          <button onClick={() => run(revokeMember(m.uid, m.version), `Revoked ${who}.`)}>Confirm: revoke {who}</button>
                          <button onClick={() => setConfirming(null)}>Cancel</button>
                        </>
                      )}
                      {!m.active && m.email && <button onClick={() => run(addMember(m.email!, m.role), `Reactivated ${who}.`)}>Reactivate</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
