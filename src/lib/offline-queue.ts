// Offline POS queue: IndexedDB pending sales, synced with idempotency keys.
export type OfflineSale = {
  id: string; // request_key uuid, also idempotency key
  kind: "pos-sale";
  restaurant_id: string;
  shift_id: string;
  cart: { id: string; quantity: number }[];
  table_label: string;
  customer_name: string;
  payment_method: "cash" | "card";
  total: number;
  actor: string; // user id or waiter device restaurant scope; multiple waiters distinct
  device_token?: string;
  created_at: number;
  attempts: number;
  last_error?: string;
};
const DB = "stampflow-offline", STORE = "pending-sales";
let memory: OfflineSale[] | null = null;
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
export async function listPending(): Promise<OfflineSale[]> {
  const all = await tx<OfflineSale[]>("readonly", (s) => s.getAll() as IDBRequest<OfflineSale[]>);
  const rows = all ?? memory ?? [];
  return [...rows].sort((a, b) => a.created_at - b.created_at);
}
export async function enqueueSale(sale: OfflineSale): Promise<OfflineSale[]> {
  const existing = await listPending();
  if (!existing.some((x) => x.id === sale.id)) { // dedupe same idempotency key
    if ((await tx("readwrite", (s) => s.put(sale))) === null && typeof indexedDB === "undefined") memory = [...existing, sale];
  }
  notify(); return listPending();
}
export async function removePending(id: string) {
  await tx("readwrite", (s) => s.delete(id));
  if (memory) memory = memory.filter((x) => x.id !== id);
  notify();
}
export async function updatePending(sale: OfflineSale) {
  await tx("readwrite", (s) => s.put(sale));
  if (memory) memory = memory.map((x) => x.id === sale.id ? sale : x);
  notify();
}
export const retryDelayMs = (attempts: number) => Math.min(60000, 2000 * 2 ** Math.min(attempts, 5));
export type SyncResult = { synced: number; failed: number; remaining: number };
let syncing = false;
export async function syncPending(send: (s: OfflineSale) => Promise<unknown>): Promise<SyncResult> {
  if (syncing) return { synced: 0, failed: 0, remaining: (await listPending()).length };
  syncing = true; let synced = 0, failed = 0;
  try {
    for (const sale of await listPending()) {
      try { await send(sale); await removePending(sale.id); synced++; }
      catch (e) { failed++; await updatePending({ ...sale, attempts: sale.attempts + 1, last_error: e instanceof Error ? e.message : "Sync failed" }); }
    }
  } finally { syncing = false; notify(); }
  return { synced, failed, remaining: (await listPending()).length };
}
export function notify() { if (typeof window !== "undefined") window.dispatchEvent(new Event("stampflow-offline-queue")); }
export function _resetMemoryForTests() { memory = []; }
