import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Google-only auth", () => {
  it("only Continue with Google, redirect back to /auth", () => {
    const auth = readFileSync("src/routes/auth.tsx", "utf8");
    expect(auth).toContain('supabase.auth.signInWithOAuth');
    expect(auth).toContain('provider: "google"');
    expect(auth).toContain('redirectTo: window.location.origin + "/auth"');
    expect(auth).toContain("Continue with Google");
    for (const banned of ["signInWithPassword","resetPasswordForEmail","auth.signUp","Forgot password","type=\"password\""]) expect(auth).not.toContain(banned);
  });
  it("password reset route and email signup code are gone", () => {
    for (const f of ["src/routes/reset-password.tsx","src/lib/auth-form.ts","src/lib/signup.functions.ts"]) expect(existsSync(f)).toBe(false);
  });
  it("email signup disabled in config, Google enabled", () => {
    const c = readFileSync("supabase/config.toml", "utf8");
    expect(c).toContain("[auth.email]\nenable_signup = false");
    expect(c).toContain("[auth.external.google]\nenabled = true");
  });
});
