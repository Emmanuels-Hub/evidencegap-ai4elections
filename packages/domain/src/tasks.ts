import type { Role } from "@evidencegap/contracts";
import { hasRoleAtLeast } from "./roles.js";

export type TaskStatus = "open" | "in_progress" | "resolution_pending" | "resolved" | "cancelled";

export interface TaskPatch {
  status?: TaskStatus | undefined;
  resolution?: string | undefined;
  assigneeId?: string | null | undefined;
  reason?: string | undefined;
  evidenceIds?: string[] | undefined;
  claimsNewObservation?: boolean | undefined;
}

export interface TaskState { status: TaskStatus; assigneeId: string | null; resolution: string | null; evidenceIds: string[] }

export type TaskDecision =
  | { ok: true; status: TaskStatus; resolution: string | null; assigneeId: string | null; evidenceIds: string[]; reason: string | null }
  | { ok: false; httpStatus: 403 | 409 | 422; message: string };

const deny = (httpStatus: 403 | 409 | 422, message: string): TaskDecision => ({ ok: false, httpStatus, message });
const CONTRIBUTOR_FIELDS = new Set(["status", "resolution", "evidenceIds", "claimsNewObservation"]);

/**
 * Pure state-machine for verification tasks (docs/STATE_MACHINES.md).
 *   open -> in_progress; open|in_progress -> resolution_pending (needs a resolution);
 *   open|in_progress|resolution_pending -> resolved (reviewer+, needs a resolution);
 *   resolution_pending -> in_progress (reviewer+, reason); resolved -> open (analyst+, reason);
 *   non-terminal -> cancelled (analyst+, reason); cancelled is terminal.
 * A contributor may only act on their own assigned task, and only on status (in_progress / resolution_pending),
 * resolution and evidence links. Reassignment and cancellation need analyst+ and a reason.
 */
export function decideTaskUpdate(input: { role: Role; actorId: string; task: TaskState; patch: TaskPatch }): TaskDecision {
  const { role, actorId, task, patch } = input;
  const isAnalyst = hasRoleAtLeast(role, "analyst");
  const isReviewer = hasRoleAtLeast(role, "reviewer");
  const isAssignee = task.assigneeId === actorId;
  if (!isAnalyst && !isAssignee) return deny(403, "Not permitted to change this task");

  const touched = Object.entries(patch).filter(([, v]) => v !== undefined).map(([k]) => k);
  if (!isAnalyst) {
    const bad = touched.filter((k) => !CONTRIBUTOR_FIELDS.has(k) && k !== "reason");
    if (bad.length) return deny(403, `Contributors cannot change: ${bad.join(", ")}`);
    if (patch.status && patch.status !== "in_progress" && patch.status !== "resolution_pending") return deny(403, "Contributors can only start a task or submit a resolution");
  }
  if (task.status === "cancelled") return deny(409, "Cancelled tasks cannot be changed");

  const reason = patch.reason?.trim() || null;
  const next = patch.status ?? task.status;
  const resolution = patch.resolution !== undefined ? (patch.resolution.trim() || null) : task.resolution;
  const evidenceIds = patch.evidenceIds ?? task.evidenceIds;
  let assigneeId = task.assigneeId;

  if (task.status === "resolved" && next === "resolved") return deny(409, "Task is already resolved; reopen it to change it");
  if (task.status === "resolved" && (patch.resolution !== undefined || patch.evidenceIds !== undefined) && next === "resolved") return deny(409, "Resolved tasks cannot be edited");

  if (patch.assigneeId !== undefined && patch.assigneeId !== task.assigneeId) {
    if (!reason) return deny(422, "A reason is required to reassign a task");
    assigneeId = patch.assigneeId;
  }

  if (next !== task.status) {
    switch (`${task.status}>${next}`) {
      case "open>in_progress": break;
      case "open>resolution_pending": case "in_progress>resolution_pending": break;
      case "open>resolved": case "in_progress>resolved": case "resolution_pending>resolved":
        if (!isReviewer) return deny(403, "Only a reviewer can mark a task resolved; submit a resolution for review instead");
        break;
      case "resolution_pending>in_progress":
        if (!isReviewer) return deny(403, "Only a reviewer can return a submitted resolution");
        if (!reason) return deny(422, "A reason is required to return a resolution");
        break;
      case "resolved>open":
        if (!isAnalyst) return deny(403, "Only an analyst or above can reopen a task");
        if (!reason) return deny(422, "A reason is required to reopen a task");
        break;
      case "open>cancelled": case "in_progress>cancelled": case "resolution_pending>cancelled":
        if (!isAnalyst) return deny(403, "Only an analyst or above can cancel a task");
        if (!reason) return deny(422, "A reason is required to cancel a task");
        break;
      default: return deny(409, `Cannot move a task from ${task.status} to ${next}`);
    }
  }

  if ((next === "resolution_pending" || next === "resolved") && !resolution) return deny(422, "A resolution is required");
  if (patch.claimsNewObservation && (next === "resolution_pending" || next === "resolved" || patch.resolution !== undefined) && evidenceIds.length === 0) {
    return deny(422, "Link at least one evidence item when the resolution reports a newly observed fact");
  }
  return { ok: true, status: next, resolution, assigneeId, evidenceIds, reason };
}
