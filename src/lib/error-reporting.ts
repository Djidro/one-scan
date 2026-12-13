// Vendor-neutral client error reporting.
//
// Errors caught by the React/TanStack error boundary are written to the console in a
// structured form. To forward them to a monitoring service (Sentry, Logtail, ...),
// assign `window.__ONE_SCAN_ERROR_HOOK__` once at startup; no other code changes needed.

export type ErrorReport = {
  message: string;
  stack?: string;
  route?: string;
  context: Record<string, unknown>;
};

declare global {
  interface Window {
    __ONE_SCAN_ERROR_HOOK__?: (report: ErrorReport) => void;
  }
}

const MAX_SERIALIZED_LENGTH = 2000;

// Loaders and server functions throw raw Responses and plain objects (for example a
// Supabase `{ message, code, details }`), which String() reduces to "[object Object]".
export function describeThrown(error: unknown): string {
  if (error instanceof Response) {
    return `Response ${error.status}${error.url ? ` at ${error.url}` : ""}`;
  }
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  const { message } = (error ?? {}) as { message?: unknown };
  if (typeof message === "string" && message.length > 0) return message;
  try {
    return JSON.stringify(error)?.slice(0, MAX_SERIALIZED_LENGTH) ?? String(error);
  } catch {
    return String(error);
  }
}

export function reportError(error: unknown, context: Record<string, unknown> = {}): void {
  if (typeof window === "undefined") return;
  const report: ErrorReport = {
    message: describeThrown(error),
    route: window.location.pathname,
    context,
  };
  if (error instanceof Error && error.stack) report.stack = error.stack;
  console.error("[one-scan] unhandled UI error", report);
  try {
    window.__ONE_SCAN_ERROR_HOOK__?.(report);
  } catch {
    // A failing monitoring hook must never break the error page itself.
  }
}
