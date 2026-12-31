import { describe, expect, it } from "vitest";
import {
  inviteLinkStatus,
  receiptText,
  refundedForOrder,
  remainingRefundable,
  searchReceipts,
  shiftReport,
  validateRefund,
  type ReceiptOrder,
  type RefundLike,
} from "@/lib/receipts";

const order = (over: Partial<ReceiptOrder>): ReceiptOrder => ({
  id: "o1",
  number: 42,
  status: "Completed",
  total: 10,
  table_number: "Table 4",
  customer_name: "Amina",
  payment_method: "cash",
  shift_id: "s1",
  created_at: "2026-12-23T10:00:00Z",
  completed_at: "2026-12-23T10:05:00Z",
  items: [{ name: "Spanish Latte", quantity: 2, price: 5 }],
  ...over,
});

const refund = (over: Partial<RefundLike>): RefundLike => ({
  id: "r1",
  order_id: "o1",
  shift_id: "s1",
  created_by: "w1",
  amount: 4,
  payment_method: "cash",
  reason: "Wrong drink",
  created_at: "2026-12-23T11:00:00Z",
  ...over,
});

describe("refund remaining + validation", () => {
  it("partial refunds reduce the remaining refundable amount", () => {
    const refunds = [refund({ amount: 4 }), refund({ id: "r2", amount: 1.5 })];
    expect(refundedForOrder(refunds, "o1")).toBe(5.5);
    expect(remainingRefundable(order({}), refunds)).toBe(4.5);
    expect(remainingRefundable(order({}), [refund({ amount: 10 })])).toBe(0);
  });
  it("requires reason, cash/card and amount within remaining", () => {
    expect(
      validateRefund({ amount: 4.5, remaining: 4.5, reason: "Wrong drink", paymentMethod: "cash" }),
    ).toBeNull();
    expect(
      validateRefund({ amount: 5, remaining: 4.5, reason: "Wrong drink", paymentMethod: "cash" }),
    ).toMatch(/more than the remaining/);
    expect(
      validateRefund({ amount: 1, remaining: 4.5, reason: "no", paymentMethod: "cash" }),
    ).toMatch(/reason/);
    expect(
      validateRefund({ amount: 1, remaining: 4.5, reason: "Wrong drink", paymentMethod: "bank" }),
    ).toMatch(/cash or card/);
    expect(
      validateRefund({
        amount: 1.0001,
        remaining: 4.5,
        reason: "Wrong drink",
        paymentMethod: "card",
      }),
    ).toMatch(/3 decimals/);
    expect(
      validateRefund({ amount: 0, remaining: 4.5, reason: "Wrong drink", paymentMethod: "card" }),
    ).toMatch(/amount/);
  });
});

describe("receipts archive search", () => {
  const orders = [
    order({}),
    order({
      id: "o2",
      number: 43,
      table_number: "Counter",
      customer_name: "Omar",
      items: [{ name: "V60", quantity: 1, price: 3 }],
      created_at: "2026-12-23T12:00:00Z",
    }),
    order({ id: "o3", number: 44, status: "Pending" }),
  ];
  it("lists completed sales only, newest first", () => {
    expect(searchReceipts(orders, "").map((o) => o.number)).toEqual([43, 42]);
  });
  it("searches number, customer, table and item", () => {
    expect(searchReceipts(orders, "#42").map((o) => o.id)).toEqual(["o1"]);
    expect(searchReceipts(orders, "amina").map((o) => o.id)).toEqual(["o1"]);
    expect(searchReceipts(orders, "counter").map((o) => o.id)).toEqual(["o2"]);
    expect(searchReceipts(orders, "spanish").map((o) => o.id)).toEqual(["o1"]);
    expect(searchReceipts(orders, "nothing")).toEqual([]);
  });
});

describe("closed shift report", () => {
  it("cash refunds reduce expected cash; variance = counted - expected", () => {
    const shift = {
      id: "s1",
      user_id: "w1",
      status: "closed",
      opened_at: "2026-12-23T08:00:00Z",
      closed_at: "2026-12-23T16:00:00Z",
      opening_cash: 20,
      closing_cash: 25.5,
      expected_total: 26,
      order_count: 2,
    };
    const orders = [
      order({ total: 10, payment_method: "cash" }),
      order({ id: "o2", number: 43, total: 6, payment_method: "card" }),
      order({ id: "o3", number: 44, total: 99, shift_id: "s2" }),
    ];
    const refunds = [
      refund({ amount: 4, payment_method: "cash" }),
      refund({ id: "r2", amount: 2, payment_method: "card" }),
      refund({ id: "r3", amount: 7, shift_id: "s2" }),
    ];
    const report = shiftReport(shift, orders, refunds);
    expect(report).toMatchObject({
      orderCount: 2,
      totalSales: 16,
      cashSales: 10,
      cardSales: 6,
      totalRefunds: 6,
      cashRefunds: 4,
      cardRefunds: 2,
      expectedCash: 26, // 20 opening + 10 cash - 4 cash refund
      countedCash: 25.5,
      variance: -0.5,
    });
    expect(report.refunds.map((r) => r.reason)).toEqual(["Wrong drink", "Wrong drink"]);
  });
  it("open shift expected cash is computed live", () => {
    const report = shiftReport(
      {
        id: "s1",
        user_id: "w1",
        status: "open",
        opened_at: "2026-12-23T08:00:00Z",
        opening_cash: 20,
        closing_cash: null,
        expected_total: null,
      },
      [order({ total: 10 })],
      [refund({ amount: 3 })],
    );
    expect(report.expectedCash).toBe(27);
    expect(report.variance).toBeNull();
  });
});

describe("shift report guest cash", () => {
  it("open shift counts a completed guest order as cash", () => {
    const report = shiftReport(
      {
        id: "s1",
        user_id: "w1",
        status: "open",
        opened_at: "2026-12-23T08:00:00Z",
        opening_cash: 20,
      },
      [
        order({ total: 1, payment_method: null }),
        order({ id: "o2", total: 6, payment_method: "card" }),
      ],
      [],
    );
    expect(report).toMatchObject({ cashSales: 1, cardSales: 6, expectedCash: 21 });
  });
});

describe("receipt text + invite link status", () => {
  it("receipt text shows items, total and refund net", () => {
    const text = receiptText({
      cafeName: "Afna Cafe",
      order: order({}),
      refunds: [refund({ amount: 4 })],
      formatMoney: (n) => `${n.toFixed(3)} OMR`,
    });
    expect(text).toContain("Afna Cafe");
    expect(text).toContain("Receipt #42");
    expect(text).toContain("2 x Spanish Latte");
    expect(text).toContain("Refunded: -4.000 OMR");
    expect(text).toContain("Net: 6.000 OMR");
  });
  it("invite status: active, revoked, expired, used up", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const base = { id: "l1", expires_at: "2026-12-30T00:00:00Z", max_uses: 2, use_count: 1 };
    expect(inviteLinkStatus(base, now)).toBe("active");
    expect(inviteLinkStatus({ ...base, revoked_at: "2026-12-23T00:00:00Z" }, now)).toBe("revoked");
    expect(inviteLinkStatus({ ...base, expires_at: "2026-12-23T00:00:00Z" }, now)).toBe("expired");
    expect(inviteLinkStatus({ ...base, use_count: 2 }, now)).toBe("used up");
  });
});

describe("shift report loaded window", () => {
  it("never reports fewer orders than close_shift recorded", () => {
    const report = shiftReport(
      {
        id: "s1",
        user_id: "w1",
        status: "closed",
        opened_at: "2026-12-23T08:00:00Z",
        closed_at: "2026-12-23T16:00:00Z",
        opening_cash: 20,
        closing_cash: 30,
        expected_total: 30,
        order_count: 1500,
      },
      [order({})],
      [],
    );
    expect(report.orderCount).toBe(1500);
    expect(report.loadedOrderCount).toBe(1);
    expect(report.expectedCash).toBe(30);
  });
});
