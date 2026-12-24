import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { claimAndNotifyTelegram, type TelegramClaimDb } from "./telegram";
import { isNewlyCreatedAccount } from "./signup-alert";

// Called ONLY from the auth page right after a fresh Google OAuth
// round-trip (never from session/login/refresh handlers). The server
// re-checks that the account was just created, so an existing user
// signing in again can never trigger it, and the DB claim
// (signup:<userId>) makes it once per user ID ever.
export const notifyNewSignup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.auth.getUser();
    if (error || !data.user || data.user.id !== context.userId) return "already" as const;
    if (!isNewlyCreatedAccount(data.user.created_at, Date.now(), data.user.email_confirmed_at)) return "already" as const;
    const email = data.user.email ?? "unknown";
    return claimAndNotifyTelegram(
      context.supabase as unknown as TelegramClaimDb,
      `signup:${context.userId}`,
      `🆕 StampFlow new signup\nEmail: ${email}\nTime: ${new Date().toISOString()}`,
    );
  });
