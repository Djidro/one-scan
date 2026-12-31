import { describe, expect, it } from "vitest";
import {
  canAccessSection,
  cartCount,
  filterPosProducts,
  posCategories,
  posTotal,
  shiftSummary,
  visibleSections,
  WAITER_NAV_SECTIONS,
  WAITER_SECTIONS,
  canEditMenu,
  countdownSeconds,
  formatCountdown,
  isValidPrepMinutes,
  orderTrackingState,
  PREP_MINUTE_OPTIONS,
  nextOrderStatuses,
  isAcceptableOrderStatus,
} from "@/lib/staff";
import { sections, type Section } from "@/lib/management";
import { waiterLabel } from "@/lib/waiter-prefs";

describe("waiter role access", () => {
  it("waiter can open sales, orders, menu, shifts, receipts, reports, settings only", () => {
    for (const s of [
      "sales",
      "orders",
      "menu",
      "shifts",
      "receipts",
      "reports",
      "settings",
    ] as Section[])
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
      "staff",
    ] as Section[])
      expect(canAccessSection("waiter", s)).toBe(false);
  });
  it("waiter nav is exactly Sales, Orders, Menu, Shifts, Receipts, Reports, Settings", () => {
    expect(WAITER_SECTIONS).toEqual([
      "sales",
      "orders",
      "menu",
      "shifts",
      "receipts",
      "reports",
      "settings",
    ]);
    expect(WAITER_NAV_SECTIONS).toEqual(WAITER_SECTIONS.slice(0, -1));
  });
  it("owner can open every section", () => {
    const all = Object.keys(sections) as Section[];
    expect(visibleSections("owner", all)).toEqual(all);
    expect(visibleSections("waiter", all).sort()).toEqual(
      ["menu", "orders", "receipts", "reports", "sales", "settings", "shifts"].sort(),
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
      totalRefunds: 0,
      cashRefunds: 0,
      cardRefunds: 0,
      expectedCash: 30.5,
    });
    // Cash refund paid from this drawer reduces expected cash; card does not.
    const withRefunds = shiftSummary(orders, "s1", 20, [
      { shift_id: "s1", amount: 3, payment_method: "cash" },
      { shift_id: "s1", amount: 1.25, payment_method: "card" },
      { shift_id: "s2", amount: 9, payment_method: "cash" },
    ]);
    expect(withRefunds.totalRefunds).toBe(4.25);
    expect(withRefunds.cashRefunds).toBe(3);
    expect(withRefunds.expectedCash).toBe(27.5);
  });
});

describe("guest pay-at-counter cash", () => {
  const guest = { shift_id: "s1", status: "Completed", total: 1, payment_method: null };
  it("counts a completed order with no payment method as cash", () => {
    expect(shiftSummary([guest], "s1", 5)).toMatchObject({
      cashSales: 1,
      cardSales: 0,
      expectedCash: 6,
    });
  });
  it("ignores it until completed, and leaves card sales and refunds as before", () => {
    const orders = [
      { ...guest, status: "Ready" },
      { ...guest, status: "Cancelled" },
      { ...guest, total: 4, payment_method: "card" },
      { ...guest, total: 3 },
    ];
    const summary = shiftSummary(orders, "s1", 5, [
      { shift_id: "s1", amount: 0.5, payment_method: "cash" },
    ]);
    expect(summary).toMatchObject({ cashSales: 3, cardSales: 4, expectedCash: 7.5 });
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

describe("order acceptance countdown", () => {
  it("offers preset prep minutes and validates custom 1-120", () => {
    expect(PREP_MINUTE_OPTIONS).toEqual([5, 10, 15, 20, 30]);
    expect(isValidPrepMinutes(1)).toBe(true);
    expect(isValidPrepMinutes(120)).toBe(true);
    expect(isValidPrepMinutes(0)).toBe(false);
    expect(isValidPrepMinutes(121)).toBe(false);
    expect(isValidPrepMinutes(7.5)).toBe(false);
  });
  it("maps order status to customer tracking state", () => {
    expect(orderTrackingState("Pending")).toBe("waiting");
    expect(orderTrackingState("Preparing")).toBe("preparing");
    expect(orderTrackingState("Ready")).toBe("ready");
    expect(orderTrackingState("Completed")).toBe("completed");
    expect(orderTrackingState("Cancelled")).toBe("cancelled");
  });
  it("counts down to ready_at, never negative", () => {
    const ready = "2026-12-23T01:15:00.000Z";
    expect(countdownSeconds(ready, Date.parse("2026-12-23T01:00:00.000Z"))).toBe(900);
    expect(countdownSeconds(ready, Date.parse("2026-12-23T01:16:00.000Z"))).toBe(0);
    expect(countdownSeconds(null, Date.now())).toBeNull();
    expect(formatCountdown(900)).toBe("15:00");
    expect(formatCountdown(65)).toBe("01:05");
    expect(formatCountdown(0)).toBe("00:00");
  });
  it("waiter cannot edit menu, owner can", () => {
    expect(canEditMenu("waiter")).toBe(false);
    expect(canEditMenu("owner")).toBe(true);
  });
});

describe("waiter settings labels", () => {
  it("translates waiter nav to Arabic", () => {
    expect(waiterLabel("orders", "ar")).toBe("الطلبات");
    expect(waiterLabel("settings", "en")).toBe("Settings");
  });
});

describe("order status transitions", () => {
  it("pending/confirmed accept via countdown, not direct Preparing/Completed", () => {
    expect(nextOrderStatuses("Pending")).toEqual(["Cancelled"]);
    expect(nextOrderStatuses("Confirmed")).toEqual(["Cancelled"]);
    expect(isAcceptableOrderStatus("Pending")).toBe(true);
    expect(isAcceptableOrderStatus("Confirmed")).toBe(true);
    expect(isAcceptableOrderStatus("Preparing")).toBe(false);
  });
  it("preparing -> ready, ready -> completed, final states locked", () => {
    expect(nextOrderStatuses("Preparing")).toEqual(["Ready", "Cancelled"]);
    expect(nextOrderStatuses("Ready")).toEqual(["Completed", "Cancelled"]);
    expect(nextOrderStatuses("Completed")).toEqual([]);
    expect(nextOrderStatuses("Cancelled")).toEqual([]);
  });
});
