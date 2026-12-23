import { describe, expect, it } from "vitest";
import { supportSchema, WHATSAPP_SUPPORT_URL } from "@/lib/support";
describe("support", () => {
  it("accepts a valid message, rejects honeypot/short", () => {
    expect(supportSchema.safeParse({ name: "Amina", email: "a@b.com", message: "I need help with my QR code please" }).success).toBe(true);
    expect(supportSchema.safeParse({ name: "Amina", email: "a@b.com", message: "hi" }).success).toBe(false);
    expect(supportSchema.safeParse({ name: "Bot", email: "a@b.com", message: "spam spam spam spam", website: "x" }).success).toBe(false);
  });
  it("whatsapp link has no email", () => {
    expect(WHATSAPP_SUPPORT_URL).toContain("wa.me/96878440900");
    expect(WHATSAPP_SUPPORT_URL).not.toContain("@");
  });
});

import { cleanResendKey, resendFailureLog, sanitizeForLog, SUPPORT_FROM } from "@/lib/support";
describe("support diagnostics (no key/email exposed)", () => {
  it("from address is on the verified domain", () => {
    expect(SUPPORT_FROM).toContain("@stampflow.net>");
  });
  it("cleans a pasted Bearer prefix / whitespace from the key", () => {
    expect(cleanResendKey("  Bearer re_abc123 \n")).toBe("re_abc123");
    expect(cleanResendKey(undefined)).toBeUndefined();
  });
  it("sanitizes emails and keys out of log text", () => {
    const out = sanitizeForLog("domain not verified for owner@example.com key re_secret123");
    expect(out).not.toContain("owner@example.com");
    expect(out).not.toContain("re_secret123");
  });
  it("failure log has status/error name and booleans only", () => {
    const log = resendFailureLog({
      status: 403,
      body: { name: "validation_error", message: "from domain not verified, to a@b.com" },
      apiKey: "re_secret123",
      inbox: "owner@example.com",
      envWasCleaned: true,
    });
    expect(log.status).toBe(403);
    expect(log.errorName).toBe("validation_error");
    expect(log.fromDomain).toBe("stampflow.net");
    expect(log.keyConfigured && log.keyFormatOk && log.inboxConfigured && log.inboxValid).toBe(true);
    expect(JSON.stringify(log)).not.toContain("re_secret123");
    expect(JSON.stringify(log)).not.toContain("owner@example.com");
    expect(JSON.stringify(log)).not.toContain("a@b.com");
  });
});
