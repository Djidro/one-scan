// A Telegram "new signup" alert is only for an account that was just
// created. Existing accounts signing in again (Google or session
// restore) have an old created_at and must never alert.
export const NEW_ACCOUNT_WINDOW_MS = 10 * 60 * 1000;
export function isNewlyCreatedAccount(
  createdAt: string | null | undefined,
  now: number = Date.now(),
  confirmedAt?: string | null,
): boolean {
  // Email accounts may confirm a while after creation; a just-confirmed
  // account is still a new signup. DB claim keeps it once per user ID.
  for (const value of [createdAt, confirmedAt]) {
    if (!value) continue;
    const t = Date.parse(value);
    if (Number.isNaN(t)) continue;
    const age = now - t;
    if (age >= -60_000 && age <= NEW_ACCOUNT_WINDOW_MS) return true;
  }
  return false;
}
