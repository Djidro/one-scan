import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  supportSchema,
  SUPPORT_SUCCESS_MESSAGE,
} from "@/lib/support";
describe("support", () => {
  it("accepts a valid message, rejects honeypot/short", () => {
    expect(supportSchema.safeParse({ name: "Amina", email: "a@b.com", message: "I need help with my QR code please" }).success).toBe(true);
    expect(supportSchema.safeParse({ name: "Amina", email: "a@b.com", message: "hi" }).success).toBe(false);
    expect(supportSchema.safeParse({ name: "Bot", email: "a@b.com", message: "spam spam spam spam", website: "x" }).success).toBe(false);
  });
  it("phone only inside WhatsApp link, never shown as text", () => {
    expect(readFileSync("src/components/platform/landing.tsx","utf8")).not.toContain("7844"+"0900");
    expect(readFileSync("src/components/platform/landing.tsx","utf8")).toContain("WhatsApp Support");
  });
  it("success says message received", () => {
    expect(SUPPORT_SUCCESS_MESSAGE).toContain("Message received");
  });
  it("saves via Supabase RPC, no Resend key needed", () => {
    const fn = readFileSync("src/lib/support.functions.ts", "utf8");
    expect(fn).toContain("submit_support_message");
    expect(fn).not.toContain("RESEND_API_KEY");
    expect(fn).not.toContain("api.resend.com");
    expect(fn).not.toContain("SUPPORT_INBOX_EMAIL");
  });
  it("migration: private table, validated anon RPC, no public read", () => {
    const sql = readFileSync(
      "supabase/migrations/20261223180000_support_messages.sql",
      "utf8",
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.support_messages");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON public.support_messages FROM PUBLIC, anon, authenticated");
    expect(sql).not.toMatch(/CREATE POLICY/i);
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.submit_support_message");
    expect(sql).toContain("TO anon, authenticated, service_role");
  });
});
