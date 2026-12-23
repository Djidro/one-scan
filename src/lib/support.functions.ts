import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { supportSchema } from "./support";
import { notifyTelegram } from "./telegram";
import { cleanEnvValue, isSupabaseSecretKey } from "@/integrations/supabase/env";

/**
 * Email Support: the form posts here; the server saves the message in
 * Supabase via the validated submit_support_message RPC (anon key only,
 * no Resend key, no service-role key). The support_messages table has RLS
 * with no public read policy, so messages are private — readable later
 * only by the owner through the Supabase dashboard / service role.
 * The owner's email address never appears in client code.
 */
function anonDb() {
  const url = cleanEnvValue(import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"]);
  const key = cleanEnvValue(
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"],
  );
  if (!url || !key || isSupabaseSecretKey(key)) return null;
  return createClient(url, key, {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
          h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

export const submitSupportMessage = createServerFn({ method: "POST" })
  .validator((v: unknown) => supportSchema.parse(v))
  .handler(async ({ data }) => {
    const db = anonDb();
    if (!db) throw new Error("Message could not be sent. Please try again.");
    const { error } = await db.rpc("submit_support_message" as never, {
      p_name: data.name,
      p_email: data.email,
      p_cafe: data.cafe,
      p_message: data.message,
    } as never);
    if (error) {
      // Safe log only: error code, never the message or email address.
      console.error("[support-message] save_failed", { code: error.code ?? "unknown" });
      throw new Error(
        /too many/i.test(error.message)
          ? "Too many messages. Please wait a little, or try again."
          : "Message could not be sent. Please try again.",
      );
    }
    await notifyTelegram(
      `💬 StampFlow support message\nName: ${data.name}\nEmail: ${data.email}\nCafe: ${data.cafe || "-"}\n\n${data.message}`,
      `support:${data.email}:${data.message.slice(0, 200)}`,
    );
    return true;
  });
