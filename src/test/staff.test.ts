import { describe, expect, it } from "vitest";
import {
  canAccessSection,
  cartCount,
  filterPosProducts,
  posCategories,
  posTotal,
  shiftSummary,
  visibleSections,
} from "@/lib/staff";
import { sections, type Section } from "@/lib/management";

describe("waiter role access", () => {
  it("waiter can open sales, orders, menu, shifts only", () => {
    for (const s of ["sales", "orders", "menu", "shifts"] as Section[])
      expect(canAccessSection("waiter", s)).toBe(true);
    for (const s of [
      "customers",
      "qr-codes",
      "rewards",
      "campaigns",
      "automation",
      "referrals",
      "feedback",
      "analytics",
      "settings",
      "staff",
    ] as Section[])
      expect(canAccessSection("waiter", s)).toBe(false);
  });
  it("owner can open every section", () => {
    const all = Object.keys(sections) as Section[];
    expect(visibleSections("owner", all)).toEqual(all);
    expect(visibleSections("waiter", all).sort()).toEqual(
      ["menu", "orders", "sales", "shifts"].sort(),
    );
  });
});

describe("shift summary", () => {
  it("counts completed sales on the shift and expected cash", () => {
    const orders = [
      { shift_id: "s1", status: "Completed", total: 10.5, payment_method: "cash" },
      { shift_id: "s1", status: "Completed", total: 4.25, payment_method: "card" },
      { shift_id: "s1", status: "Cancelled", total: 99, payment_method: "cash" },
      { shift_id: "s2", status: "Completed", total: 7, payment_method: "cash" },
      { shift_id: null, status: "Completed", total: 3, payment_method: null },
    ];
    expect(shiftSummary(orders, "s1", 20)).toEqual({
      orderCount: 2,
      totalSales: 14.75,
      cashSales: 10.5,
      cardSales: 4.25,
      expectedCash: 30.5,
    });
  });
});

describe("POS total", () => {
  it("uses 3-decimal money", () => {
    expect(
      posTotal([
        { price: 1.5, quantity: 2 },
        { price: 0.333, quantity: 3 },
      ]),
    ).toBe(3.999);
  });
});

describe("POS catalogue", () => {
  const products = [
    { name: "Spanish Latte", category: "Coffee", description: "Iced", available: true },
    { name: "Croissant", category: "Bakery", description: "Butter", available: false },
    { name: "V60", category: "Coffee", description: "Filter", available: true },
  ];
  it("lists categories with All first, no duplicates", () => {
    expect(posCategories(products)).toEqual(["All", "Coffee", "Bakery"]);
  });
  it("filters by category and search, keeps sold-out visible", () => {
    expect(filterPosProducts(products, "Coffee", "").map((p) => p.name)).toEqual([
      "Spanish Latte",
      "V60",
    ]);
    expect(filterPosProducts(products, "All", "butter").map((p) => p.name)).toEqual(["Croissant"]);
    expect(filterPosProducts(products, "Bakery", "latte")).toEqual([]);
  });
  it("counts cart items", () => {
    expect(cartCount([{ quantity: 2 }, { quantity: 3 }])).toBe(5);
    expect(cartCount([])).toBe(0);
  });
});
