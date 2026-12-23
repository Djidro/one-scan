import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("signup without email confirmation", () => {
  it("signs in immediately when signup returns a session, no waiting screen", () => {
    const auth = readFileSync("src/routes/auth.tsx", "utf8");
    expect(auth).toContain("if (r.data.session)");
    expect(auth).not.toContain("Check your email");
    expect(auth).not.toContain("Waiting for confirmation");
    expect(auth).not.toContain("Resend confirmation");
  });

  it("disables email confirmations in Supabase config", () => {
    const config = readFileSync("supabase/config.toml", "utf8");
    expect(config).toContain("enable_confirmations = false");
  });
});
