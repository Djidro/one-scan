import { describe, expect, it, beforeEach } from "vitest";
import { enqueueItem, enqueueSale, listPending, syncPending, retryDelayMs, pendingOpenShift, _resetMemoryForTests, type OfflineItem, type OfflineSale } from "@/lib/offline-queue";
const sale = (id: string, actor = "w1"): OfflineSale => ({ id, kind: "pos-sale", restaurant_id: "r", shift_id: "s", cart: [{ id: "p", quantity: 1 }], table_label: "", customer_name: "", payment_method: "cash", total: 1, actor, created_at: Date.now(), attempts: 0 });
describe("offline queue", () => {
  beforeEach(() => _resetMemoryForTests());
  it("dedupes same idempotency key, keeps multiple waiters", async () => {
    await enqueueSale(sale("a")); await enqueueSale(sale("a")); await enqueueSale(sale("b", "w2"));
    expect((await listPending()).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("removes only after server confirms; failure stays pending with attempts", async () => {
    await enqueueSale(sale("a")); await enqueueSale(sale("b"));
    const r = await syncPending(async (s) => { if (s.id === "b") throw new Error("offline"); });
    expect(r).toEqual({ synced: 1, failed: 1, remaining: 1 });
    const left = await listPending(); expect(left[0]!.id).toBe("b"); expect(left[0]!.attempts).toBe(1);
    const r2 = await syncPending(async () => 42); expect(r2.remaining).toBe(0);
  });
  it("retry backoff caps", () => { expect(retryDelayMs(0)).toBe(2000); expect(retryDelayMs(99)).toBe(60000); });
  it("offline shift: open syncs before its sales and close, even out of order", async () => {
    const t = Date.now();
    await enqueueItem({ id: "close1", kind: "shift-close", restaurant_id: "r", shift_id: "shift1", closing_cash: 10, notes: "", actor: "w1", created_at: t + 2, attempts: 0 });
    await enqueueSale({ ...sale("sale1"), shift_id: "shift1", created_at: t + 1 });
    await enqueueItem({ id: "shift1", kind: "shift-open", restaurant_id: "r", opening_cash: 5, actor: "w1", created_at: t, attempts: 0 });
    expect(pendingOpenShift(await listPending(), "r", "w1")).toBeNull(); // close queued
    const sent: string[] = [];
    const r = await syncPending(async (i: OfflineItem) => { sent.push(i.kind); });
    expect(sent).toEqual(["shift-open", "pos-sale", "shift-close"]);
    expect(r.remaining).toBe(0);
  });
  it("failed shift-open blocks its sales/close that run, nothing lost", async () => {
    await enqueueItem({ id: "shift1", kind: "shift-open", restaurant_id: "r", opening_cash: 5, actor: "w1", created_at: 1, attempts: 0 });
    await enqueueSale({ ...sale("sale1"), shift_id: "shift1", created_at: 2 });
    expect(pendingOpenShift(await listPending(), "r", "w1")?.id).toBe("shift1");
    const sent: string[] = [];
    const r = await syncPending(async (i: OfflineItem) => { sent.push(i.kind); throw new Error("fetch failed"); });
    expect(sent).toEqual(["shift-open"]); // sale not attempted against missing shift
    expect(r.remaining).toBe(2);
  });
  it("queue has no expiry: 30-day-old items still sync", async () => {
    await enqueueItem({ id: "shift1", kind: "shift-open", restaurant_id: "r", opening_cash: 5, actor: "w1", created_at: Date.now() - 30 * 864e5, attempts: 9 });
    const r = await syncPending(async () => 1);
    expect(r).toEqual({ synced: 1, failed: 0, remaining: 0 });
  });
});
