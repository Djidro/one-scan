// Sign-up hardening helpers: password suggestion, disposable-email check,
// CAPTCHA site key, and errors that are safe to show without revealing
// whether an email address has an account.
import { cleanEnvValue } from "@/integrations/supabase/env";

const SETS = ["abcdefghijkmnopqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%^&*-_=+?"];

function randomBelow(max: number): number {
  const limit = Math.floor(2 ** 32 / max) * max; // rejection sampling, no modulo bias
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0]! >= limit);
  return buf[0]! % max;
}

export function generatePassword(length = 20): string {
  const all = SETS.join("");
  const chars = SETS.map((set) => set[randomBelow(set.length)]!);
  while (chars.length < length) chars.push(all[randomBelow(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

// Not exhaustive: add domains as fake sign-ups appear.
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com", "20minutemail.com", "dispostable.com", "emailondeck.com", "fakeinbox.com",
  "getairmail.com", "getnada.com", "grr.la", "guerrillamail.com", "guerrillamail.net",
  "guerrillamail.org", "guerrillamailblock.com", "maildrop.cc", "mailinator.com", "mailnesia.com",
  "mailsac.com", "mintemail.com", "mohmal.com", "sharklasers.com", "spamgourmet.com",
  "temp-mail.io", "temp-mail.org", "tempail.com", "tempmail.com", "tempmailo.com",
  "throwawaymail.com", "trashmail.com", "yopmail.com", "yopmail.fr", "yopmail.net",
]);

export function isDisposableEmail(email: string): boolean {
  const parts = email.trim().toLowerCase().split("@").pop()!.replace(/\.$/, "").split(".");
  return parts.some((_, i) => DISPOSABLE_DOMAINS.has(parts.slice(i).join(".")));
}

export const captchaSiteKey = () => cleanEnvValue(import.meta.env["VITE_TURNSTILE_SITE_KEY"]);

type AuthErrorLike = { message?: string | undefined; code?: string | undefined; status?: number | undefined; name?: string | undefined };

/** For reset/resend: the only errors that don't depend on the account.
 * null = show the same neutral message as success (per-address limits and
 * mail failures happen only for real accounts, so they must stay hidden). */
export function visibleSendError(e: AuthErrorLike): string | null {
  const m = (e.message ?? "").toLowerCase();
  if (e.code === "captcha_failed" || m.includes("captcha")) return "Security check failed. Please try again.";
  if (e.code === "over_request_rate_limit") return "Too many attempts. Please wait a few minutes and try again.";
  if (e.status === 0 || m.includes("failed to fetch")) return "Network problem. Check your internet and try again.";
  return null;
}

/** signUp errors that would reveal the address is already registered. */
export function revealsAccount(e: AuthErrorLike): boolean {
  return e.code === "user_already_exists" || e.code === "email_exists" ||
    /already (been )?registered|only request this (once|after)/i.test(e.message ?? "");
}

export const RESET_SENT_MESSAGE =
  "If this email is registered, a password reset link was sent. Check your inbox and spam folder.";
export const SIGNUP_SENT_MESSAGE =
  "Check your inbox. If this email is new, we sent a confirmation link: open it on any device to finish. Already registered? Sign in or use Forgot password.";
export const RESEND_SENT_MESSAGE =
  "If this email is waiting for confirmation, a new link is on its way. Check your inbox and spam folder.";
