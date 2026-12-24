import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { confirmErrorMessage, isVerifiedUser, loginErrorMessage, safeNextPath } from "@/lib/auth-flow";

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
    for (const s of ['verifyOtp({ type: "email", token_hash: tokenHash })',
      "exchangeCodeForSession(code)","already confirmed","Resend confirmation email","Email confirmed"])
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
