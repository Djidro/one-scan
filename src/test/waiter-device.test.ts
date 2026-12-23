import { describe, expect, it } from "vitest";
import { isValidWaiterPin, parseWaiterDevice } from "@/lib/waiter-device";

describe("waiter PIN device", () => {
  it("PIN is 4-8 numbers only", () => {
    expect(isValidWaiterPin("1234")).toBe(true);
    expect(isValidWaiterPin("12345678")).toBe(true);
    expect(isValidWaiterPin("123")).toBe(false);
    expect(isValidWaiterPin("123456789")).toBe(false);
    expect(isValidWaiterPin("12a4")).toBe(false);
    expect(isValidWaiterPin("")).toBe(false);
  });
  it("stored device parses only when token valid and not expired", () => {
    const good = JSON.stringify({
      token: "a".repeat(43),
      name: "Ahmed",
      restaurantId: "r1",
      restaurantName: "Cafe",
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });
    expect(parseWaiterDevice(good)?.name).toBe("Ahmed");
    expect(parseWaiterDevice(null)).toBeNull();
    expect(parseWaiterDevice("not json")).toBeNull();
    expect(
      parseWaiterDevice(
        JSON.stringify({ token: "short", restaurantId: "r1", expiresAt: "2999-01-01" }),
      ),
    ).toBeNull();
    expect(
      parseWaiterDevice(
        JSON.stringify({
          token: "a".repeat(43),
          restaurantId: "r1",
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        }),
      ),
    ).toBeNull();
  });
});
