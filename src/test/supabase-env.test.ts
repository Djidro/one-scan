import { describe, expect, it } from "vitest";
import { cleanEnvValue, isSupabaseSecretKey } from "@/integrations/supabase/env";

describe("cleanEnvValue", () => {
  it("strips a pasted .env NAME= prefix", () => {
    expect(cleanEnvValue("VITE_SUPABASE_URL=https://abc.supabase.co")).toBe(
      "https://abc.supabase.co",
    );
    expect(cleanEnvValue("SUPABASE_PUBLISHABLE_KEY=sb_publishable_x")).toBe("sb_publishable_x");
  });
  it("leaves clean values and undefined alone", () => {
    expect(cleanEnvValue("https://abc.supabase.co")).toBe("https://abc.supabase.co");
    expect(cleanEnvValue(undefined)).toBeUndefined();
    expect(cleanEnvValue('  "https://abc.supabase.co" ')).toBe("https://abc.supabase.co");
  });
  it("strips quotes around a whole pasted .env line", () => {
    expect(cleanEnvValue('"VITE_SUPABASE_URL=https://abc.supabase.co"')).toBe(
      "https://abc.supabase.co",
    );
    expect(cleanEnvValue("VITE_SUPABASE_URL='https://abc.supabase.co'")).toBe(
      "https://abc.supabase.co",
    );
  });
});

describe("isSupabaseSecretKey", () => {
  const jwt = (role: string) =>
    `header.${btoa(JSON.stringify({ role })).replaceAll("=", "")}.signature`;
  it("detects new secret keys and legacy service-role JWTs", () => {
    expect(isSupabaseSecretKey("sb_secret_example")).toBe(true);
    expect(isSupabaseSecretKey(jwt("service_role"))).toBe(true);
  });
  it("allows publishable and anon keys", () => {
    expect(isSupabaseSecretKey("sb_publishable_example")).toBe(false);
    expect(isSupabaseSecretKey(jwt("anon"))).toBe(false);
    expect(isSupabaseSecretKey(undefined)).toBe(false);
    expect(isSupabaseSecretKey("not-a-key")).toBe(false);
  });
});
