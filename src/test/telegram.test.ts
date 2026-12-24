import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { notifyTelegram, sendTelegram } from "@/lib/telegram";
import { WHATSAPP_SUPPORT_URL } from "@/lib/support";
describe("telegram alerts", () => {
  it("no env = no-op, no fetch", async () => {
    const f = vi.fn();
    expect(await sendTelegram("hi", { token: "", chatId: "", fetchFn: f as never })).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it("sends to bot API with chat id, truncates", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await sendTelegram("x".repeat(4000), { token: "t", chatId: "42", fetchFn: f as never })).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("api.telegram.org/bott/sendMessage");
    const body = JSON.parse(String(init.body));
    expect(body.chat_id).toBe("42"); expect(body.text.length).toBe(3500);
  });
  it("failure returns false, never throws", async () => {
    const f = vi.fn(async () => { throw new Error("down"); });
    expect(await sendTelegram("hi", { token: "t", chatId: "1", fetchFn: f as never })).toBe(false);
  });
  it("hooks wired, secrets server-only", () => {
    for (const file of ["src/lib/support.functions.ts", "src/lib/telegram.functions.ts"])
      expect(readFileSync(file, "utf8")).toMatch(/notifyTelegram|claimAndNotifyTelegram/);
    const client = readFileSync("src/components/platform/landing.tsx", "utf8") +
      readFileSync("src/components/platform/session.tsx", "utf8");
    expect(client).not.toContain("TELEGRAM_BOT_TOKEN");
    expect(readFileSync("src/lib/telegram.ts", "utf8")).not.toContain("VITE_TELEGRAM");
  });
  it("whatsapp button restored, number only in link", () => {
    expect(WHATSAPP_SUPPORT_URL).toContain("https://wa.me/968" + "78440900");
    const landing = readFileSync("src/components/platform/landing.tsx", "utf8");
    expect(landing).toContain("WhatsApp Support");
    expect(landing).not.toContain("7844" + "0900");
  });
});

describe("one alert for signup, cafe soon after suppressed", () => {
  it("signup alert wired once-per-user, cafe uses persistent claim", () => {
    const session = readFileSync("src/components/platform/session.tsx", "utf8");
    const platform = readFileSync("src/lib/platform.functions.ts", "utf8");
    const fns = readFileSync("src/lib/telegram.functions.ts", "utf8");
    expect(session).toContain("notifyNewSignup");
    expect(fns).toContain("signup:${context.userId}");
    expect(platform).toContain("claimAndNotifyTelegram");
    expect(platform).toContain("cafe:${r.id}");
    const migration = readFileSync(
      "supabase/migrations/20261223230000_telegram_persistent_dedupe.sql", "utf8");
    expect(migration).toContain("claim_telegram_alert");
    expect(migration).toContain("interval '30 minutes'");
    expect(migration).toContain("telegram_sent_at = created_at");
  });
  it("claim outcomes: already/suppressed send nothing, claimed sends once", async () => {
    const { claimAndNotifyTelegram } = await import("@/lib/telegram");
    process.env["TELEGRAM_BOT_TOKEN"] = ""; process.env["TELEGRAM_CHAT_ID"] = "";
    const db = (data: string) => ({ rpc: async () => ({ data, error: null }) });
    expect(await claimAndNotifyTelegram(db("already") as never, "signup:1", "x")).toBe("already");
    expect(await claimAndNotifyTelegram(db("suppressed") as never, "cafe:1", "x")).toBe("suppressed");
    // claimed but no Telegram env -> send fails -> claim released for retry
    const calls: string[] = [];
    const db2 = { rpc: async (fn: string) => { calls.push(fn); return { data: "claimed", error: null }; } };
    expect(await claimAndNotifyTelegram(db2 as never, "signup:2", "x")).toBe("failed");
    expect(calls).toEqual(["claim_telegram_alert", "release_telegram_alert"]);
  });
});
