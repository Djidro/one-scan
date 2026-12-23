import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkEmailDomain, emailDomain } from "@/lib/email-domain";

const mx = (records: { exchange: string; priority: number }[]) => async () => records;
const fail = (code: string) => async () => { throw Object.assign(new Error(code), { code }); };

describe("signup email must be a real, mail-accepting domain", () => {
  it("accepts a domain with MX records (incl. plus addressing)", async () => {
    const r = await checkEmailDomain("nadjibharera+test@gmail.com",
      mx([{ exchange: "gmail-smtp-in.l.google.com", priority: 5 }]));
    expect(r.ok).toBe(true);
  });
  it("rejects fake domains: no MX, null MX, nonexistent, reserved", async () => {
    expect((await checkEmailDomain("a@no-mail-xyz.com", mx([]))).ok).toBe(false);
    expect((await checkEmailDomain("a@nullmx.com", mx([{ exchange: ".", priority: 0 }]))).ok).toBe(false);
    expect((await checkEmailDomain("a@doesnotexist12345.com", fail("ENOTFOUND"))).ok).toBe(false);
    expect((await checkEmailDomain("a@example.com", mx([{ exchange: "x", priority: 1 }]))).ok).toBe(false);
    expect((await checkEmailDomain("a@foo.test", mx([{ exchange: "x", priority: 1 }]))).ok).toBe(false);
    const r = await checkEmailDomain("a@no-mail-xyz.com", mx([]));
    if (!r.ok) expect(r.message).toContain("real email");
  });
  it("temporary DNS failure does not block real signups", async () => {
    const r = await checkEmailDomain("a@gmail.com", fail("ETIMEOUT"));
    expect(r.ok).toBe(true);
  });
  it("domain parsing rejects malformed addresses", () => {
    expect(emailDomain("not-an-email")).toBeNull();
    expect(emailDomain("a@localhost")).toBeNull();
    expect(emailDomain("a@bad_domain.com")).toBeNull();
    expect(emailDomain("A@Gmail.COM")).toBe("gmail.com");
  });
  it("signup form checks MX on the server before creating the account", () => {
    const auth = readFileSync("src/routes/auth.tsx", "utf8");
    expect(auth.indexOf("validateSignupEmail")).toBeLessThan(auth.indexOf("supabase.auth.signUp"));
    const fns = readFileSync("src/lib/signup.functions.ts", "utf8");
    expect(fns).toContain("node:dns/promises");
    expect(fns).toContain("resolveMx");
  });
});
