import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { claimAndNotifyTelegram, type TelegramClaimDb } from "./telegram";

// Called by the client after signup and on sign-in. Server verifies the
// caller; the DB claim (admin_notifications) makes it once-per-user
// ever, so repeat sign-ins and old/backfilled accounts never re-alert.
// If a cafe alert already went out within 30 minutes, this is
// suppressed: signup+cafe in the normal flow = one Telegram message.
export const notifyNewSignup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const email = (context.claims as { email?: string }).email ?? "unknown";
    return claimAndNotifyTelegram(
      context.supabase as unknown as TelegramClaimDb,
      `signup:${context.userId}`,
      `🆕 StampFlow new signup\nEmail: ${email}\nTime: ${new Date().toISOString()}`,
    );
  });
