// Offline queue: IndexedDB pending POS sales + shift open/close, synced
// in dependency order with idempotency keys. No expiry: items stay until
// the server confirms. A shift opened offline gets a client UUID that
// becomes the real shifts.id on sync, so offline sales/close referencing
// it need no remapping.
export type OfflineSale = {
  id: string; kind: "pos-sale"; restaurant_id: string; shift_id: string;
  cart: { id: string; quantity: number }[]; table_label: string;
  customer_name: string; payment_method: "cash" | "card"; total: number;
  actor: string; device_token?: string; created_at: number;
  attempts: number; last_error?: string;
};
export type OfflineShiftOpen = {
  id: string; // client shift uuid = future shifts.id, also idempotency key
  kind: "shift-open"; restaurant_id: string; opening_cash: number;
  actor: string; device_token?: string; created_at: number;
  attempts: number; last_error?: string;
};
export type OfflineShiftClose = {
  id: string; kind: "shift-close"; restaurant_id: string; shift_id: string;
  closing_cash: number; notes: string; actor: string; device_token?: string;
  created_at: number; attempts: number; last_error?: string;
};
export type OfflineItem = OfflineSale | OfflineShiftOpen | OfflineShiftClose;
const DB = "stampflow-offline", STORE = "pending-sales";
let memory: OfflineItem[] | null = null;
function idb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((res) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" }); };
    r.onsuccess = () => res(r.result); r.onerror = () => res(null);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await idb(); if (!db) return null;
  return new Promise((res) => { const q = fn(db.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => res(q.result); q.onerror = () => res(null); });
}
/** Dependency order: shift-open before its sales, sales before shift-close. */
export function sortPending(items: OfflineItem[]): OfflineItem[] {
  const rank = (i: OfflineItem) => i.kind === "shift-open" ? 0 : i.kind === "pos-sale" ? 1 : 2;
  return [...items].sort((a, b) => a.created_at - b.created_at || rank(a) - rank(b))
    .sort((a, b) => {
      const dep = (x: OfflineItem) => x.kind === "shift-open" ? x.id : x.shift_id;
      return dep(a) === dep(b) ? rank(a) - rank(b) : 0;
    });
}
export async function listPending(): Promise<OfflineItem[]> {
  const all = await tx<OfflineItem[]>("readonly", (s) => s.getAll() as IDBRequest<OfflineItem[]>);
  return sortPending(all ?? memory ?? []);
}
export async function enqueueItem(item: OfflineItem): Promise<OfflineItem[]> {
  const existing = await listPending();
  if (!existing.some((x) => x.id === item.id)) {
    if ((await tx("readwrite", (s) => s.put(item))) === null && typeof indexedDB === "undefined") memory = [...existing, item];
  }
  notify(); return listPending();
}
export const enqueueSale = (sale: OfflineSale) => enqueueItem(sale);
export async function removePending(id: string) {
  await tx("readwrite", (s) => s.delete(id));
  if (memory) memory = memory.filter((x) => x.id !== id);
  notify();
}
export async function updatePending(item: OfflineItem) {
  await tx("readwrite", (s) => s.put(item));
  if (memory) memory = memory.map((x) => x.id === item.id ? item : x);
  notify();
}
/** Local (not yet synced) open shift for this actor/restaurant, if any. */
export function pendingOpenShift(items: OfflineItem[], restaurantId: string, actor: string): OfflineShiftOpen | null {
  const closed = new Set(items.filter((i) => i.kind === "shift-close").map((i) => (i as OfflineShiftClose).shift_id));
  return items.find((i): i is OfflineShiftOpen =>
    i.kind === "shift-open" && i.restaurant_id === restaurantId && i.actor === actor && !closed.has(i.id)) ?? null;
}
export const pendingCloseIds = (items: OfflineItem[]) =>
  new Set(items.filter((i) => i.kind === "shift-close").map((i) => (i as OfflineShiftClose).shift_id));
export const isNetworkError = (e: unknown) =>
  e instanceof Error && /fetch|network|offline|failed|load failed/i.test(e.message);
export const retryDelayMs = (attempts: number) => Math.min(60000, 2000 * 2 ** Math.min(attempts, 5));
export type SyncResult = { synced: number; failed: number; remaining: number };
let syncing = false;
export async function syncPending(send: (s: OfflineItem) => Promise<unknown>): Promise<SyncResult> {
  if (syncing) return { synced: 0, failed: 0, remaining: (await listPending()).length };
  syncing = true; let synced = 0, failed = 0;
  const blockedShifts = new Set<string>(); // open failed -> skip its sales/close this run
  try {
    for (const item of await listPending()) {
      const depShift = item.kind === "shift-open" ? item.id : item.shift_id;
      if (item.kind !== "shift-open" && blockedShifts.has(depShift)) { failed++; continue; }
      try { await send(item); await removePending(item.id); synced++; }
      catch (e) {
        failed++;
        if (item.kind === "shift-open") blockedShifts.add(item.id);
        await updatePending({ ...item, attempts: item.attempts + 1, last_error: e instanceof Error ? e.message : "Sync failed" });
      }
    }
  } finally { syncing = false; notify(); }
  return { synced, failed, remaining: (await listPending()).length };
}
export function notify() { if (typeof window !== "undefined") window.dispatchEvent(new Event("stampflow-offline-queue")); }
export function _resetMemoryForTests() { memory = []; }
