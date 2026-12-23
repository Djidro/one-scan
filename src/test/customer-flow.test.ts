import { describe, expect, it } from "vitest";
import {
  addCartItem,
  buildCustomerReturnPath,
  matchesMenuSearch,
  sanitizeSavedCart,
} from "@/lib/customer-flow";

describe("addCartItem", () => {
  it("honours the full quantity on a first add (AI recommendation)", () => {
    expect(addCartItem([], "a", 3)).toEqual([{ id: "a", quantity: 3 }]);
  });
  it("caps at 20 and removes at zero", () => {
    expect(addCartItem([{ id: "a", quantity: 19 }], "a", 5)).toEqual([{ id: "a", quantity: 20 }]);
    expect(addCartItem([{ id: "a", quantity: 1 }], "a", -1)).toEqual([]);
    expect(addCartItem([], "a", -1)).toEqual([]);
  });
});

describe("sanitizeSavedCart", () => {
  it("merges duplicates, drops unavailable/malformed rows, caps quantity", () => {
    const raw = [
      { id: "a", quantity: 15 },
      { id: "a", quantity: 15 },
      { id: "gone", quantity: 2 },
      { id: "b", quantity: 0 },
      { id: "b", quantity: 2.5 },
      "junk",
      null,
    ];
    expect(sanitizeSavedCart(raw, new Set(["a", "b"]))).toEqual([{ id: "a", quantity: 20 }]);
  });
  it("returns empty for non-array storage", () => {
    expect(sanitizeSavedCart("nope", new Set(["a"]))).toEqual([]);
    expect(sanitizeSavedCart(null, new Set())).toEqual([]);
  });
});

describe("matchesMenuSearch", () => {
  const latte = { name: "Spanish Latte", description: "Sweet milk", category: "Coffee" };
  it("matches category as well as name/description", () => {
    expect(matchesMenuSearch(latte, "coffee")).toBe(true);
    expect(matchesMenuSearch(latte, "SPANISH")).toBe(true);
    expect(matchesMenuSearch(latte, "pizza")).toBe(false);
    expect(matchesMenuSearch(latte, "  ")).toBe(true);
  });
});

describe("buildCustomerReturnPath", () => {
  it("keeps table QR context through sign-in", () => {
    expect(buildCustomerReturnPath("cafe", { qr: "abc", table: "5", referralCode: "X1" })).toBe(
      "/restaurant/cafe?qr=abc&table=5&ref=X1",
    );
    expect(buildCustomerReturnPath("cafe", {})).toBe("/restaurant/cafe");
    expect(buildCustomerReturnPath("cafe", { table: "Table 5" })).toBe(
      "/restaurant/cafe?table=Table+5",
    );
  });
});
