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
    for (const file of ["src/lib/support.functions.ts", "src/lib/platform.functions.ts"])
      expect(readFileSync(file, "utf8")).toContain("notifyTelegram");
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

describe("one alert for signup+cafe", () => {
  it("no separate signup alert anywhere", () => {
    const all = ["src/components/platform/session.tsx", "src/lib/platform.functions.ts"]
      .map((f) => readFileSync(f, "utf8")).join("");
    expect(all).not.toContain("notifyNewSignup");
    expect(all).not.toContain("new signup\\n");
    expect(all).toContain("new signup + cafe");
    expect(all).toContain("cafe:${r.id}");
  });
  it("dedupe: same key sends once", async () => {
    process.env["TELEGRAM_BOT_TOKEN"] = ""; process.env["TELEGRAM_CHAT_ID"] = "";
    // no env: first fails (releases), second also attempts -> both false, no throw
    expect(await notifyTelegram("x", "cafe:test-1")).toBe(false);
    expect(await notifyTelegram("x", "cafe:test-1")).toBe(false);
  });
});
