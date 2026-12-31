import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { listOwnerBackups, signOwnerBackup } from "./backup-access";

const cafe = z.object({ restaurant_id: z.string().uuid() });

export const listBackups = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) => cafe.parse(v))
  .handler(({ context, data }) =>
    listOwnerBackups(
      context.supabase as unknown as SupabaseClient,
      context.userId,
      data.restaurant_id,
    ),
  );

export const getBackupUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) => cafe.extend({ name: z.string().max(40) }).parse(v))
  .handler(({ context, data }) =>
    signOwnerBackup(
      context.supabase as unknown as SupabaseClient,
      context.userId,
      data.restaurant_id,
      data.name,
    ),
  );
