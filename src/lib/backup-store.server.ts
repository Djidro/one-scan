// Service-role implementation of BackupStore. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { BACKUP_BUCKET, PAGE_SIZE, fetchAll, type BackupStore } from "./backup-auto";

export function supabaseBackupStore(): BackupStore {
  // Untyped: backup_runs is newer than the generated Database types.
  const db = supabaseAdmin as unknown as SupabaseClient;
  const files = () => db.storage.from(BACKUP_BUCKET);
  const check = <T>(res: { data: T; error: { message: string } | null }) => {
    if (res.error) throw new Error(res.error.message);
    return res.data;
  };
  return {
    listRestaurants: () =>
      fetchAll(async (after) => {
        let q = db.from("restaurants").select("*").order("id").limit(PAGE_SIZE);
        if (after) q = q.gt("id", after);
        return check(await q) ?? [];
      }),
    async doneIds(week) {
      const rows = await fetchAll(async (after) => {
        let q = db
          .from("backup_runs")
          .select("id:restaurant_id")
          .eq("week", week)
          .eq("status", "ok")
          .order("restaurant_id")
          .limit(PAGE_SIZE);
        if (after) q = q.gt("restaurant_id", after);
        return (check(await q) ?? []) as { id: string }[];
      });
      return new Set(rows.map((r) => r.id));
    },
    async page(table, restaurantId, after) {
      let q = db
        .from(table)
        .select("*")
        .eq("restaurant_id", restaurantId)
        .order("id")
        .limit(PAGE_SIZE);
      if (after) q = q.gt("id", after);
      return check(await q) ?? [];
    },
    async listFiles(restaurantId) {
      return (check(await files().list(restaurantId, { limit: 100 })) ?? []).map((f) => f.name);
    },
    async upload(path, body) {
      const { error } = await files().upload(path, body, {
        contentType: "application/gzip",
        upsert: false,
      });
      if (!error) return "created";
      if (/already exists|duplicate/i.test(error.message)) return "exists";
      throw new Error(error.message);
    },
    async remove(paths) {
      check(await files().remove(paths));
    },
    async record(run) {
      const row = {
        size_bytes: null,
        order_count: null,
        error: null,
        ...run,
        updated_at: new Date().toISOString(),
      };
      if (run.status === "ok") {
        check(await db.from("backup_runs").upsert(row, { onConflict: "restaurant_id,week" }));
        return;
      }
      check(
        await db
          .from("backup_runs")
          .upsert(row, { onConflict: "restaurant_id,week", ignoreDuplicates: true }),
      );
      check(
        await db
          .from("backup_runs")
          .update(row)
          .eq("restaurant_id", run.restaurant_id)
          .eq("week", run.week)
          .neq("status", "ok"),
      );
    },
  };
}
