import { cleanEnvValue } from "@/integrations/supabase/env";
/** Server-only Telegram alerts. Import ONLY from *.functions.ts server code.
 * Token/chat id come from env (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID);
 * never VITE_, never sent to the client, never logged. No env = no-op. */
export async function sendTelegram(
  text: string,
  opts: { token?: string; chatId?: string; fetchFn?: typeof fetch } = {},
): Promise<boolean> {
  const token = cleanEnvValue(opts.token ?? process.env["TELEGRAM_BOT_TOKEN"]);
  const chatId = cleanEnvValue(opts.chatId ?? process.env["TELEGRAM_CHAT_ID"]);
  if (!token || !chatId) return false;
  try {
    const res = await (opts.fetchFn ?? fetch)(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 3500), disable_web_page_preview: true }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) console.error("[telegram] send_failed", { status: res.status });
    return res.ok;
  } catch {
    console.error("[telegram] send_failed", { status: "network" });
    return false;
  }
}
// Server-side dedupe: same key within 10 minutes sends only once
// (concurrent duplicates reserved before sending; failed send releases).
const sentKeys = new Map<string, number>();
export async function notifyTelegram(text: string, dedupeKey?: string): Promise<boolean> {
  if (!dedupeKey) return sendTelegram(text).catch(() => false);
  const now = Date.now();
  for (const [k, t] of sentKeys) if (now - t > 10 * 60 * 1000) sentKeys.delete(k);
  if (sentKeys.has(dedupeKey)) return false;
  sentKeys.set(dedupeKey, now);
  const ok = await sendTelegram(text).catch(() => false);
  if (!ok) sentKeys.delete(dedupeKey);
  return ok;
}
