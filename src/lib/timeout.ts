/**
 * Race a promise against a timeout so a hung auth/session/network call can
 * never leave a screen on "Loading…" forever. Rejects with `message` after
 * `ms`; the underlying promise is left to settle on its own.
 */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

/** Resolve to `fallback` instead of rejecting when the promise times out/fails. */
export async function withTimeoutFallback<T>(
  promise: PromiseLike<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  try {
    return await withTimeout(promise, ms, "timed out");
  } catch {
    return fallback;
  }
}
