// A Telegram "new signup" alert is only for an account that was just
// created. Existing accounts signing in again (Google or session
// restore) have an old created_at and must never alert.
export const NEW_ACCOUNT_WINDOW_MS = 10 * 60 * 1000;
export function isNewlyCreatedAccount(
  createdAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return false;
  const age = now - created;
  return age >= -60_000 && age <= NEW_ACCOUNT_WINDOW_MS;
}
