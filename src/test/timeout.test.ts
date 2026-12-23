import { describe, expect, it } from "vitest";
import { withTimeout, withTimeoutFallback } from "@/lib/timeout";

const never = new Promise<string>(() => {});

describe("withTimeout (waiter screen must never load forever)", () => {
  it("resolves fast promises unchanged", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1000, "slow")).resolves.toBe("ok");
  });
  it("rejects hung promises with the given message", async () => {
    await expect(withTimeout(never, 10, "took too long")).rejects.toThrow("took too long");
  });
  it("fallback resolves hung/failed promises to the fallback", async () => {
    await expect(withTimeoutFallback(never, 10, null)).resolves.toBeNull();
    await expect(withTimeoutFallback(Promise.reject(new Error("x")), 1000, "fb")).resolves.toBe(
      "fb",
    );
    await expect(withTimeoutFallback(Promise.resolve("v"), 1000, "fb")).resolves.toBe("v");
  });
});
