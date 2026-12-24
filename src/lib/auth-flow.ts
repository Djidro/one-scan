// Shared auth helpers. Email confirmation uses ONE flow end to end:
// PKCE for OAuth/code links, and token_hash verifyOtp for email links
// (token_hash works when the email is opened on a different device,
// where the PKCE code verifier from signup does not exist).
export const RESEND_COOLDOWN_SECONDS = 60;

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

export function confirmErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").toLowerCase();
  if (m.includes("expired") || m.includes("otp_expired"))
    return "This confirmation link has expired. Enter your email below to get a new one.";
  if (m.includes("already") && (m.includes("confirm") || m.includes("verified") || m.includes("registered")))
    return "This email is already confirmed. You can sign in now.";
  if (m.includes("code verifier") || m.includes("pkce"))
    return "This link was opened on a different device or browser. Enter your email below to get a new confirmation link, then open it on this device.";
  if (m.includes("invalid") || m.includes("not found") || m.includes("token"))
    return "This confirmation link is invalid or was already used. If you already confirmed, sign in. Otherwise enter your email below for a new link.";
  if (m.includes("fetch") || m.includes("network") || m.includes("failed to fetch"))
    return "Network problem. Check your internet and open the link again.";
  return raw ? `Confirmation failed: ${raw}` : "Confirmation failed. Enter your email below for a new link.";
}

export function loginErrorMessage(raw: string | null | undefined): string {
  const m = (raw ?? "").toLowerCase();
  if (m.includes("email not confirmed") || m.includes("not confirmed"))
    return "Please confirm your email first. Open the confirmation link we sent, or resend it below.";
  if (m.includes("invalid login credentials"))
    return "Wrong email or password. If you signed up with Google, use Continue with Google.";
  if (m.includes("fetch") || m.includes("network"))
    return "Network problem. Check your internet and try again.";
  return raw || "Sign in failed. Please try again.";
}
