import { describe, expect, it, beforeEach } from "vitest";
import { enqueueSale, listPending, syncPending, retryDelayMs, _resetMemoryForTests, type OfflineSale } from "@/lib/offline-queue";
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
});
