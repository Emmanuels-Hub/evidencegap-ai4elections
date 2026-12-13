export const MAX_ATTEMPTS = 3;
export type JobOutcome = "noop" | "succeeded" | "failed" | "requeued" | "cancelled" | "aborted";
