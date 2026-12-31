// Owner-only access to stored backups. `db` is the CALLER's client, so
// row-level security applies on top of the explicit owner check.
import type { SupabaseClient } from "@supabase/supabase-js";
import { BACKUP_BUCKET, KEEP_BACKUPS, isBackupFile } from "./backup-auto";

export async function assertOwner(db: SupabaseClient, userId: string, restaurantId: string) {
  const { data, error } = await db
    .from("restaurants")
    .select("id")
    .eq("id", restaurantId)
    .eq("owner_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Only the café owner can access backups.");
}

export async function listOwnerBackups(db: SupabaseClient, userId: string, restaurantId: string) {
  await assertOwner(db, userId, restaurantId);
  const [files, runs] = await Promise.all([
    db.storage.from(BACKUP_BUCKET).list(restaurantId, { limit: 100 }),
    db
      .from("backup_runs")
      .select("week,status,error,order_count,updated_at")
      .eq("restaurant_id", restaurantId)
      .order("week", { ascending: false })
      .limit(KEEP_BACKUPS),
  ]);
  if (files.error) throw new Error(files.error.message);
  if (runs.error) throw new Error(runs.error.message);
  return {
    files: (files.data ?? [])
      .filter((f) => isBackupFile(f.name))
      .sort((a, b) => b.name.localeCompare(a.name))
      .map((f) => ({ name: f.name, created_at: f.created_at as string | null })),
    // Newest run only: an older failure is not current news.
    failure:
      runs.data?.[0]?.status === "failed"
        ? (runs.data[0] as { week: string; error: string | null })
        : null,
  };
}

export async function signOwnerBackup(
  db: SupabaseClient,
  userId: string,
  restaurantId: string,
  name: string,
) {
  if (!isBackupFile(name)) throw new Error("Unknown backup file.");
  await assertOwner(db, userId, restaurantId);
  const { data, error } = await db.storage
    .from(BACKUP_BUCKET)
    .createSignedUrl(`${restaurantId}/${name}`, 60);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
