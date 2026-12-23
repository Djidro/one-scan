export const CONFIRMATION_POLL_MS = 5_000;
export const CONFIRMATION_TIMEOUT_MS = 10 * 60_000;
export const CONFIRMATION_RATE_LIMIT_BACKOFF_MS = 60_000;

type AuthErrorLike =
  | { message?: string | undefined; code?: string | undefined; status?: number | undefined }
  | null
  | undefined;

/** True only while the account exists but its email is not confirmed yet. */
export function isEmailNotConfirmedError(error: AuthErrorLike): boolean {
  if (!error) return false;
  return (
    error.code === "email_not_confirmed" ||
    /email not confirmed|confirm your email/i.test(error.message ?? "")
  );
}

export function isRateLimitError(error: AuthErrorLike): boolean {
  if (!error) return false;
  return (
    error.status === 429 ||
    error.code === "over_request_rate_limit" ||
    /rate limit|too many/i.test(error.message ?? "")
  );
}

/**
 * Decide what the waiting screen does after a sign-in attempt.
 * - success: confirmed, continue into the app
 * - wait: still unconfirmed, poll again
 * - backoff: rate limited, wait longer before polling again
 * - stop: anything else (e.g. wrong password for an existing account) —
 *   never keep guessing; show the user a clear next step instead.
 */
export function confirmationAttemptOutcome(
  error: AuthErrorLike,
  hasSession: boolean,
): "success" | "wait" | "backoff" | "stop" {
  if (!error && hasSession) return "success";
  if (isEmailNotConfirmedError(error)) return "wait";
  if (isRateLimitError(error)) return "backoff";
  return "stop";
}

/** Supabase returns a user with no identities when the email already has an account. */
export function isExistingAccountSignup(
  user: { identities?: unknown[] | null } | null | undefined,
): boolean {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0;
}
