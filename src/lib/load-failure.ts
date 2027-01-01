/** The parts of a Supabase error that are safe to log. */
type FailureCause = { code?: unknown } | null | undefined;

/**
 * Writes why a required read failed to the server log: the step, the error code and the HTTP status
 * only, because messages, details and hints can hold personal data. Status 0 means that the
 * database could not be reached at all.
 */
export function logLoadFailure(step: string, cause?: FailureCause, status?: number) {
  const code = typeof cause?.code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(cause.code) ? cause.code : "none";
  console.error(`load failed: step=${step} code=${code} status=${status ?? "unknown"}`);
}

/** The error a page throws when a required read failed; its cause goes to the log first. */
export function loadFailure(step: string, message: string, cause?: FailureCause, status?: number) {
  logLoadFailure(step, cause, status);
  return new Error(message);
}
