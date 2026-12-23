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
