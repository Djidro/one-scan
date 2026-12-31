// Scheduled café backups. Pure logic (no env, no secrets): the database and
// storage are injected, so the route and the tests run the same code.
import { backupJson } from "./backup";

export const BACKUP_BUCKET = "cafe-backups";
export const KEEP_BACKUPS = 4;
/** Per-file cap after gzip (matches the bucket limit): 4 files = 40 MB per café at most. */
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const PAGE_SIZE = 1000;
const FILE_RE = /^\d{4}-W\d{2}\.json\.gz$/;

export const isBackupFile = (name: string) => FILE_RE.test(name);

/** ISO-8601 week in UTC, e.g. 2026-W53. One file per café per week. */
export function weekKey(now: Date) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // Thursday decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

type Row = Record<string, unknown> & { id: string };
/** Rows with id > after, ordered by id, at most PAGE_SIZE. */
export type PageFetcher = (after: string | null) => Promise<Row[]>;

/** Keyset pagination: stops only on an empty page, so a lower API "max rows"
 * setting cannot truncate, and rows added mid-export cannot shift pages. */
export async function fetchAll(page: PageFetcher) {
  const all: Row[] = [];
  let after: string | null = null;
  for (;;) {
    const rows = await page(after);
    if (!rows.length) return all;
    all.push(...rows);
    after = rows[rows.length - 1]!.id;
  }
}

export type Table = "menu_products" | "orders" | "shifts" | "refunds" | "qr_codes";
export type RunRecord = {
  restaurant_id: string;
  week: string;
  status: "ok" | "failed";
  size_bytes?: number;
  order_count?: number;
  error?: string;
};
export type BackupStore = {
  listRestaurants(): Promise<Row[]>;
  /** Restaurant ids that already have an ok record for this week. */
  doneIds(week: string): Promise<Set<string>>;
  page(table: Table, restaurantId: string, after: string | null): Promise<Row[]>;
  listFiles(restaurantId: string): Promise<string[]>;
  /** Must not overwrite: returns "exists" if the file is already there. */
  upload(path: string, body: Uint8Array): Promise<"created" | "exists">;
  remove(paths: string[]): Promise<void>;
  /** A "failed" record must never replace an "ok" one. */
  record(run: RunRecord): Promise<void>;
};

export async function gzip(text: string) {
  // Writer/reader form: Blob.stream() is missing in some runtimes (jsdom tests).
  const cs = new CompressionStream("gzip");
  const writer = cs.writable.getWriter();
  void writer.write(new TextEncoder().encode(text));
  void writer.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

const newestFirst = (rows: Row[], column: string) =>
  [...rows].sort((a, b) => String(b[column] ?? "").localeCompare(String(a[column] ?? "")));

export async function buildBackup(store: BackupStore, restaurant: Row, now: Date) {
  const all = (table: Table) => fetchAll((after) => store.page(table, restaurant.id, after));
  // One at a time to stay gentle on the free-tier database.
  const products = await all("menu_products");
  const orders = await all("orders");
  const shifts = await all("shifts");
  const refunds = await all("refunds");
  const qr = await all("qr_codes");
  const json = backupJson(
    {
      restaurant,
      products: newestFirst(products, "created_at").reverse(),
      orders: newestFirst(orders, "created_at"),
      shifts: newestFirst(shifts, "opened_at"),
      refunds: newestFirst(refunds, "created_at"),
      qr,
    },
    now,
  );
  return { json, orderCount: orders.length };
}

/** Deletes only our own weekly files beyond the newest KEEP_BACKUPS. */
export async function prune(store: BackupStore, restaurantId: string, keep = KEEP_BACKUPS) {
  const names = (await store.listFiles(restaurantId)).filter(isBackupFile).sort().reverse();
  const old = names.slice(keep).map((n) => `${restaurantId}/${n}`);
  if (old.length) await store.remove(old);
  return old;
}

async function backupOne(
  store: BackupStore,
  restaurant: Row,
  week: string,
  done: boolean,
  now: Date,
  maxBytes: number,
) {
  const file = `${week}.json.gz`;
  const exists = (await store.listFiles(restaurant.id)).includes(file);
  let outcome: "created" | "skipped" = "skipped";
  if (!exists) {
    const { json, orderCount } = await buildBackup(store, restaurant, now);
    const body = await gzip(json);
    if (body.byteLength > maxBytes)
      throw new Error(`Backup is ${body.byteLength} bytes, over the ${maxBytes} byte limit`);
    if ((await store.upload(`${restaurant.id}/${file}`, body)) === "created") {
      outcome = "created";
      await store.record({
        restaurant_id: restaurant.id,
        week,
        status: "ok",
        size_bytes: body.byteLength,
        order_count: orderCount,
      });
    }
  }
  // File present but no ok record (earlier run stopped in between): repair it.
  if (outcome === "skipped" && !done)
    await store.record({ restaurant_id: restaurant.id, week, status: "ok" });
  await prune(store, restaurant.id);
  return outcome;
}

export async function runBackups(
  store: BackupStore,
  { now = new Date(), budgetMs = 45_000, maxBytes = MAX_BACKUP_BYTES, clock = Date.now } = {},
) {
  const week = weekKey(now);
  const done = await store.doneIds(week);
  // Cafés still waiting for this week go first.
  const cafes = (await store.listRestaurants()).sort(
    (a, b) => Number(done.has(a.id)) - Number(done.has(b.id)),
  );
  const summary = {
    week,
    created: 0,
    skipped: 0,
    deferred: 0,
    failed: [] as { restaurant_id: string; error: string }[],
  };
  const started = clock();
  for (const cafe of cafes) {
    if (clock() - started > budgetMs) {
      if (!done.has(cafe.id)) summary.deferred++; // picked up by the next daily run
      continue;
    }
    try {
      summary[await backupOne(store, cafe, week, done.has(cafe.id), now, maxBytes)]++;
    } catch (e) {
      const error = (e instanceof Error ? e.message : "Unknown error").slice(0, 300);
      console.error("[backup] failed", { restaurant_id: cafe.id, week, error });
      summary.failed.push({ restaurant_id: cafe.id, error });
      await store
        .record({ restaurant_id: cafe.id, week, status: "failed", error })
        .catch(() =>
          console.error("[backup] could not record failure", { restaurant_id: cafe.id }),
        );
    }
  }
  return summary;
}
