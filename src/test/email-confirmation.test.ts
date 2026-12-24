import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { confirmErrorMessage, isVerifiedUser, loginErrorMessage, parseConfirmParams, safeNextPath } from "@/lib/auth-flow";

const read = (f: string) => readFileSync(f, "utf8");

describe("email + Google auth with confirmation", () => {
  it("auth page: email signup/login/forgot + Google, PKCE code exchange", () => {
    const auth = read("src/routes/auth.tsx");
    for (const s of ["supabase.auth.signUp","emailRedirectTo: confirmUrl()","/auth/confirm?next=",
      "supabase.auth.signInWithPassword","supabase.auth.resetPasswordForEmail","/reset-password",
      "supabase.auth.resend","RESEND_COOLDOWN_SECONDS","Continue with Google",
      'provider: "google"',"supabase.auth.exchangeCodeForSession"]) expect(auth).toContain(s);
  });
  it("confirm page: token_hash verifyOtp email + PKCE exchange, resend, errors", () => {
    expect(existsSync("src/routes/auth_.confirm.tsx")).toBe(true);
    const c = read("src/routes/auth_.confirm.tsx");
    for (const s of ["verifyOtp({ type: p.otpType, token_hash: p.tokenHash })",
      "exchangeCodeForSession(p.code)","setSession","accessToken","already confirmed","Resend confirmation email","Email confirmed","PENDING_CONFIRM_EMAIL_KEY"])
      expect(c).toContain(s);
    const r = read("src/routes/reset-password.tsx");
    expect(r).toContain('verifyOtp({ type: "recovery", token_hash: tokenHash })');
    expect(r).toContain("updateUser({ password })");
  });
  it("client is PKCE, no auto URL session detection race", () => {
    const c = read("src/integrations/supabase/client.ts");
    expect(c).toContain("flowType: 'pkce'");
    expect(c).toContain("detectSessionInUrl: false");
  });
  it("unverified users never become session user (protected pages gate)", () => {
    const s = read("src/components/platform/session.tsx");
    expect(s).toContain("isVerifiedUser");
    expect(isVerifiedUser({ email_confirmed_at: null })).toBe(false);
    expect(isVerifiedUser({ email_confirmed_at: "2026-12-24T00:00:00Z" })).toBe(true);
    expect(isVerifiedUser(null)).toBe(false);
  });
  it("config: email signup + confirmations ON, confirm/reset redirects", () => {
    const c = read("supabase/config.toml");
    expect(c).toContain("[auth.email]\nenable_signup = true");
    expect(c).toContain("enable_confirmations = true");
    expect(c).toContain("https://stampflow.net/auth/confirm");
    expect(c).toContain("https://stampflow.net/reset-password");
  });
  it("customer footer shows no phone/contact number", () => {
    const c = read("src/components/platform/customer.tsx");
    expect(c).not.toContain("tel:${r.phone}");
    expect(c).toContain("Powered by StampFlow");
    // WhatsApp support button stays, number only inside link
    expect(read("src/components/platform/landing.tsx")).toContain("WhatsApp Support");
  });
  it("error messages are clear", () => {
    expect(confirmErrorMessage("otp_expired")).toContain("expired");
    expect(confirmErrorMessage("Token has expired or is invalid")).toContain("expired");
    expect(confirmErrorMessage("code verifier missing")).toContain("different device");
    expect(loginErrorMessage("Email not confirmed")).toContain("confirm your email");
    expect(safeNextPath("//evil.com")).toBe("/");
    expect(safeNextPath("/manage/orders")).toBe("/manage/orders");
  });
});

describe("confirmation link shapes + demo placement", () => {
  it("parses token_hash, code and implicit hash session links", () => {
    expect(parseConfirmParams("?token_hash=abc&type=email&next=/manage/settings", ""))
      .toMatchObject({ tokenHash: "abc", otpType: "email", next: "/manage/settings" });
    expect(parseConfirmParams("?code=xyz", "")).toMatchObject({ code: "xyz" });
    expect(parseConfirmParams("", "#access_token=a&refresh_token=r&type=signup"))
      .toMatchObject({ accessToken: "a", refreshToken: "r" });
    expect(parseConfirmParams("?next=https://evil.example", "").next).toBe("/");
  });
  it("demo only on homepage, not sign-in page", () => {
    expect(read("src/routes/auth.tsx")).not.toContain("Try demo");
    expect(read("src/components/platform/shell.tsx")).toContain("Landing onDemo");
  });
  it("unconfirmed cleanup migration is guarded", () => {
    const m = read("supabase/migrations/20261224233000_cleanup_unconfirmed_signups.sql");
    for (const s of ["email_confirmed_at IS NULL", "30 days", "owner_id = u.id", "pg_cron"])
      expect(m).toContain(s);
  });
});
