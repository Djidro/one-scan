import { createFileRoute } from "@tanstack/react-router";
import { cleanEnvValue } from "@/integrations/supabase/env";
import { isCronRequest } from "@/lib/cron-auth";

export const Route = createFileRoute("/api/cron/backup")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (
          !isCronRequest(
            request.headers.get("authorization"),
            cleanEnvValue(process.env["CRON_SECRET"]),
          )
        )
          return new Response("Unauthorized", { status: 401 });
        const { notifyTelegram } = await import("@/lib/telegram");
        try {
          const { runBackups } = await import("@/lib/backup-auto");
          const { supabaseBackupStore } = await import("@/lib/backup-store.server");
          const summary = await runBackups(supabaseBackupStore());
          console.info("[backup] run", summary);
          if (summary.failed.length || summary.deferred)
            await notifyTelegram(
              `⚠️ StampFlow backup ${summary.week}\nFailed: ${summary.failed.length}\nDeferred: ${summary.deferred}\n` +
                summary.failed
                  .slice(0, 10)
                  .map((f) => `${f.restaurant_id}: ${f.error}`)
                  .join("\n"),
            );
          return Response.json(summary, { status: summary.failed.length ? 500 : 200 });
        } catch (e) {
          const error = e instanceof Error ? e.message : "Unknown error";
          console.error("[backup] run failed", { error });
          await notifyTelegram(`⚠️ StampFlow backup run failed: ${error}`);
          return new Response("Backup run failed", { status: 500 });
        }
      },
    },
  },
});
