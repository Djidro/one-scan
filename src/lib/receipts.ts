/**
 * Batch 2 pure logic: receipts archive, refunds and closed-shift reports.
 * Money is 3-decimal (OMR). The database RPC is the authority; these
 * helpers mirror it for display and form validation.
 */

import { isCashSale } from "./staff";

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export type RefundLike = {
  id?: string;
  order_id: string;
  shift_id?: string | null;
  created_by?: string | null;
  amount: number;
  payment_method: string;
  reason: string;
  created_at?: string;
};

export type ReceiptOrder = {
  id: string;
  number: number;
  status: string;
  total: number;
  subtotal?: number;
  discount?: number;
  table_number: string;
  customer_name?: string | null;
  payment_method?: string | null;
  shift_id?: string | null;
  created_at: string;
  completed_at?: string | null;
  items: unknown;
};

export type ReceiptItem = { name: string; quantity: number; price: number };

export function receiptItems(items: unknown): ReceiptItem[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    return [
      {
        name: String(row["name"] ?? "Item"),
        quantity: Number(row["quantity"] ?? 1) || 1,
        price: Number(row["price"] ?? 0) || 0,
      },
    ];
  });
}

export function refundedForOrder(refunds: RefundLike[], orderId: string): number {
  return round3(
    refunds.filter((r) => r.order_id === orderId).reduce((n, r) => n + Number(r.amount), 0),
  );
}

export function remainingRefundable(
  order: { id: string; total: number },
  refunds: RefundLike[],
): number {
  return Math.max(0, round3(Number(order.total) - refundedForOrder(refunds, order.id)));
}

/** Mirror of refund_order RPC validation. Returns an error message or null. */
export function validateRefund(input: {
  amount: number;
  remaining: number;
  reason: string;
  paymentMethod: string;
}): string | null {
  if (input.paymentMethod !== "cash" && input.paymentMethod !== "card")
    return "Choose cash or card";
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) return "Write a refund reason (3-500 characters)";
  if (!Number.isFinite(input.amount) || input.amount <= 0) return "Enter a refund amount";
  if (round3(input.amount) !== input.amount) return "Refund amount can have at most 3 decimals";
  if (input.amount > input.remaining)
    return `Refund is more than the remaining ${input.remaining.toFixed(3)}`;
  return null;
}

/** Completed sales only, newest first, matching number/customer/table/item. */
export function searchReceipts<T extends ReceiptOrder>(orders: T[], search: string): T[] {
  const q = search.trim().toLowerCase().replace(/^#/, "");
  const completed = orders
    .filter((o) => o.status === "Completed")
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!q) return completed;
  return completed.filter((o) => {
    const items = receiptItems(o.items)
      .map((i) => i.name)
      .join(" ");
    return `${o.number} ${o.customer_name ?? ""} ${o.table_number} ${items}`
      .toLowerCase()
      .includes(q);
  });
}

export type ShiftLike = {
  id: string;
  user_id: string | null;
  staff_id?: string | null;
  status: string;
  opened_at: string;
  closed_at?: string | null;
  opening_cash: number;
  closing_cash?: number | null;
  expected_total?: number | null;
  order_count?: number;
  notes?: string;
};

export type ShiftReport = {
  orderCount: number;
  /** Orders for this shift present in the loaded workspace window. When
   * this is below orderCount, older orders were not loaded and the sales
   * totals below are partial (expected cash stays authoritative). */
  loadedOrderCount: number;
  totalSales: number;
  cashSales: number;
  cardSales: number;
  totalRefunds: number;
  cashRefunds: number;
  cardRefunds: number;
  /** opening + cash sales - cash refunds (what close_shift stores). */
  expectedCash: number;
  countedCash: number | null;
  variance: number | null;
  refunds: RefundLike[];
};

/** Report for one shift. Sales count orders sold on the shift; refunds
 * count refunds paid out during the shift (linked by shift_id). */
export function shiftReport(
  shift: ShiftLike,
  orders: ReceiptOrder[],
  refunds: RefundLike[],
): ShiftReport {
  const mine = orders.filter((o) => o.shift_id === shift.id && o.status === "Completed");
  const myRefunds = refunds
    .filter((r) => r.shift_id === shift.id)
    .sort((a, b) => Date.parse(a.created_at ?? "") - Date.parse(b.created_at ?? ""));
  const sum = (rows: { total?: number; amount?: number }[], key: "total" | "amount") =>
    round3(rows.reduce((n, r) => n + Number(r[key] ?? 0), 0));
  const cashSales = sum(mine.filter(isCashSale), "total");
  const cardSales = sum(
    mine.filter((o) => o.payment_method === "card"),
    "total",
  );
  const cashRefunds = sum(
    myRefunds.filter((r) => r.payment_method === "cash"),
    "amount",
  );
  const cardRefunds = sum(
    myRefunds.filter((r) => r.payment_method === "card"),
    "amount",
  );
  const expectedCash =
    shift.expected_total != null && shift.status === "closed"
      ? round3(Number(shift.expected_total))
      : round3(Number(shift.opening_cash) + cashSales - cashRefunds);
  const countedCash = shift.closing_cash != null ? round3(Number(shift.closing_cash)) : null;
  return {
    // close_shift stored the true count; the loaded orders window is
    // capped, so never report fewer orders than the shift recorded.
    orderCount: Math.max(mine.length, shift.order_count ?? 0),
    loadedOrderCount: mine.length,
    totalSales: sum(mine, "total"),
    cashSales,
    cardSales,
    totalRefunds: round3(cashRefunds + cardRefunds),
    cashRefunds,
    cardRefunds,
    expectedCash,
    countedCash,
    variance: countedCash == null ? null : round3(countedCash - expectedCash),
    refunds: myRefunds,
  };
}

/** Plain-text receipt for share / print / copy. */
export function receiptText(input: {
  cafeName: string;
  order: ReceiptOrder;
  refunds: RefundLike[];
  formatMoney: (n: number) => string;
}): string {
  const { cafeName, order, refunds, formatMoney } = input;
  const lines = [
    cafeName,
    `Receipt #${order.number}`,
    new Date(order.completed_at ?? order.created_at).toLocaleString(),
    `Table: ${order.table_number}`,
  ];
  if (order.customer_name) lines.push(`Customer: ${order.customer_name}`);
  lines.push("---");
  for (const item of receiptItems(order.items)) {
    lines.push(`${item.quantity} x ${item.name}  ${formatMoney(item.price * item.quantity)}`);
  }
  lines.push("---");
  if (Number(order.discount ?? 0) > 0)
    lines.push(`Discount: -${formatMoney(Number(order.discount))}`);
  lines.push(`Total: ${formatMoney(Number(order.total))}`);
  if (order.payment_method) lines.push(`Paid: ${order.payment_method}`);
  const refunded = refundedForOrder(refunds, order.id);
  if (refunded > 0) {
    lines.push(`Refunded: -${formatMoney(refunded)}`);
    lines.push(`Net: ${formatMoney(round3(Number(order.total) - refunded))}`);
  }
  lines.push("Thank you!");
  return lines.join("\n");
}

/** Waiter invite links: one waiter only, dead 20 minutes after creation
 * or as soon as that waiter joins, whichever comes first. */
export const INVITE_LINK_MINUTES = 20;
export const INVITE_LINK_MAX_USES = 1;

export type InviteLinkLike = {
  id: string;
  expires_at: string;
  max_uses: number;
  use_count: number;
  revoked_at?: string | null;
};

export function inviteLinkStatus(
  link: InviteLinkLike,
  nowMs: number,
): "active" | "revoked" | "expired" | "used up" {
  if (link.revoked_at) return "revoked";
  if (Date.parse(link.expires_at) <= nowMs) return "expired";
  if (link.use_count >= link.max_uses) return "used up";
  return "active";
}
