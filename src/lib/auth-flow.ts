// Shared auth helpers. Email confirmation accepts every link shape
// Supabase can send, so the user never has to type their email again:
//  1. token_hash (email template link) -> verifyOtp, any device.
//  2. ?code= (PKCE redirect) -> exchangeCodeForSession, same browser.
//  3. #access_token/#refresh_token (implicit redirect from the default
//     ConfirmationURL template) -> setSession. This was previously
//     ignored (detectSessionInUrl is off), so a valid confirmation
//     landed on the "enter your email" resend form.
export const RESEND_COOLDOWN_SECONDS = 60;
export const PENDING_CONFIRM_EMAIL_KEY = "stampflow-pending-confirm-email";

export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  return value;
}

/** A user may use protected pages only after confirming their email.
 * Google accounts arrive confirmed; email accounts must click the link. */
export function isVerifiedUser(
  user: { email_confirmed_at?: string | null; confirmed_at?: string | null } | null | undefined,
): boolean {
  return Boolean(user && (user.email_confirmed_at || user.confirmed_at));
}

export type ConfirmParams = {
  tokenHash: string | null;
  otpType: "email" | "signup" | "magiclink";
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  error: string | null;
  next: string;
};

export function parseConfirmParams(search: string, hash: string): ConfirmParams {
  const params = new URLSearchParams(search);
  const frag = new URLSearchParams(hash.replace(/^#/, ""));
  const get = (k: string) => params.get(k) || frag.get(k);
  const rawType = (get("type") || "email").toLowerCase();
  const otpType = rawType === "signup" || rawType === "magiclink" ? rawType : "email";
  return {
    tokenHash: get("token_hash"),
    otpType,
    code: get("code"),
    accessToken: frag.get("access_token"),
    refreshToken: frag.get("refresh_token"),
    error: get("error_description") || get("error"),
    next: safeNextPath(params.get("next"), "/"),
  };
}

export function confirmErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").toLowerCase();
  if (m.includes("expired") || m.includes("otp_expired"))
    return "This confirmation link has expired. Tap Resend below to get a new one.";
  if (m.includes("already") && (m.includes("confirm") || m.includes("verified") || m.includes("registered")))
    return "This email is already confirmed. You can sign in now.";
  if (m.includes("code verifier") || m.includes("pkce"))
    return "This link was opened on a different device or browser. Tap Resend below to get a new confirmation link, then open it on this device.";
  if (m.includes("invalid") || m.includes("not found") || m.includes("token"))
    return "This confirmation link is invalid or was already used. If you already confirmed, sign in. Otherwise tap Resend below for a new link.";
  if (m.includes("fetch") || m.includes("network") || m.includes("failed to fetch"))
    return "Network problem. Check your internet and open the link again.";
  return raw ? `Confirmation failed: ${raw}` : "Confirmation failed. Tap Resend below for a new link.";
}

export function loginErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").toLowerCase();
  if (m.includes("email not confirmed") || m.includes("not confirmed"))
    return "Please confirm your email first. Open the confirmation link we sent, or resend it below.";
  if (m.includes("captcha"))
    return "Security check failed. Please try again.";
  if (m.includes("invalid login credentials"))
    return "Wrong email or password. If you signed up with Google, use Continue with Google.";
  if (m.includes("fetch") || m.includes("network"))
    return "Network problem. Check your internet and try again.";
  return raw || "Sign in failed. Please try again.";
}
