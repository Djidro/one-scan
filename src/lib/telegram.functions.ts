import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { notifyTelegram } from "./telegram";
/** Called by the client once after sign-in; server only alerts for accounts
 * created in the last 48h, using the verified user (no client-supplied data). */
export const notifyNewSignup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.auth.getUser();
    const user = data.user;
    if (!user?.created_at) return false;
    if (Date.now() - Date.parse(user.created_at) > 48 * 3600 * 1000) return false;
    return notifyTelegram(
      `🆕 StampFlow new signup\nEmail: ${user.email ?? "unknown"}\nTime: ${new Date().toISOString()}`,
    );
  });
