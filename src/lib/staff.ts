import type { Section } from "./management";

export type WorkspaceRole = "owner" | "waiter";

/** Sections a waiter may open. Everything else is owner-only. */
export const WAITER_SECTIONS: Section[] = [
  "sales",
  "orders",
  "menu",
  "shifts",
  "receipts",
  "reports",
  "settings",
];

/** Waiter sidebar order (Settings is rendered separately after these). */
export const WAITER_NAV_SECTIONS: Section[] = WAITER_SECTIONS.filter(
  (section) => section !== "settings",
);

export function canAccessSection(role: WorkspaceRole, section: Section): boolean {
  return role === "owner" || WAITER_SECTIONS.includes(section);
}

export function visibleSections(role: WorkspaceRole, all: Section[]): Section[] {
  return all.filter((s) => canAccessSection(role, s));
}

export type ShiftOrder = {
  shift_id?: string | null;
  status: string;
  total: number;
  payment_method?: string | null;
};

export type ShiftRefund = {
  shift_id?: string | null;
  amount: number;
  payment_method?: string | null;
};

export type ShiftSummary = {
  orderCount: number;
  totalSales: number;
  cashSales: number;
  cardSales: number;
  totalRefunds: number;
  cashRefunds: number;
  cardRefunds: number;
  expectedCash: number;
};

/** Guest pay-at-counter orders have no payment_method; once Completed they are cash.
 * Keep in step with close_shift / waiter_close_shift. */
export function isCashSale(order: { payment_method?: string | null }): boolean {
  return (order.payment_method ?? "cash") === "cash";
}

/** Summary of completed sales on one shift. Expected cash = opening + cash sales - cash refunds. */
export function shiftSummary(
  orders: ShiftOrder[],
  shiftId: string,
  openingCash: number,
  refunds: ShiftRefund[] = [],
): ShiftSummary {
  const mine = orders.filter((o) => o.shift_id === shiftId && o.status === "Completed");
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const cashSales = round3(mine.filter(isCashSale).reduce((n, o) => n + Number(o.total), 0));
  const cardSales = round3(
    mine.filter((o) => o.payment_method === "card").reduce((n, o) => n + Number(o.total), 0),
  );
  const totalSales = round3(mine.reduce((n, o) => n + Number(o.total), 0));
  const myRefunds = refunds.filter((r) => r.shift_id === shiftId);
  const cashRefunds = round3(
    myRefunds.filter((r) => r.payment_method === "cash").reduce((n, r) => n + Number(r.amount), 0),
  );
  const cardRefunds = round3(
    myRefunds.filter((r) => r.payment_method === "card").reduce((n, r) => n + Number(r.amount), 0),
  );
  return {
    orderCount: mine.length,
    totalSales,
    cashSales,
    cardSales,
    totalRefunds: round3(cashRefunds + cardRefunds),
    cashRefunds,
    cardRefunds,
    // Cash refunds paid from this drawer reduce expected cash at close.
    expectedCash: round3(openingCash + cashSales - cashRefunds),
  };
}

export function posTotal(lines: { price: number; quantity: number }[]): number {
  return Math.round(lines.reduce((n, l) => n + l.price * l.quantity, 0) * 1000) / 1000;
}

export type PosProduct = {
  name: string;
  category: string;
  description?: string | null;
  available: boolean;
};

export function posCategories(products: PosProduct[]): string[] {
  return ["All", ...new Set(products.map((p) => p.category).filter(Boolean))];
}

export function filterPosProducts<T extends PosProduct>(
  products: T[],
  category: string,
  search: string,
): T[] {
  const q = search.trim().toLowerCase();
  return products.filter(
    (p) =>
      (category === "All" || p.category === category) &&
      (!q || `${p.name} ${p.category} ${p.description ?? ""}`.toLowerCase().includes(q)),
  );
}

export function cartCount(lines: { quantity: number }[]): number {
  return lines.reduce((n, l) => n + l.quantity, 0);
}

/** Prep-time choices a waiter picks when accepting a QR table order. */
export const PREP_MINUTE_OPTIONS = [5, 10, 15, 20, 30] as const;

export function isValidPrepMinutes(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 120;
}

/** Waiters may only toggle menu availability; owner edits everything. */
export function canEditMenu(role: WorkspaceRole): boolean {
  return role === "owner";
}

export type OrderTrackingState =
  "waiting" | "preparing" | "ready" | "completed" | "cancelled" | "unknown";

export function orderTrackingState(status: string): OrderTrackingState {
  switch (status) {
    case "Pending":
    case "Confirmed":
      return "waiting";
    case "Preparing":
      return "preparing";
    case "Ready":
      return "ready";
    case "Completed":
      return "completed";
    case "Cancelled":
      return "cancelled";
    default:
      return "unknown";
  }
}

/** Seconds left until ready_at (never negative); null when no ready time. */
export function countdownSeconds(readyAt: string | null | undefined, nowMs: number): number | null {
  if (!readyAt) return null;
  const target = Date.parse(readyAt);
  if (Number.isNaN(target)) return null;
  return Math.max(0, Math.ceil((target - nowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/**
 * Status changes allowed from the Orders screen. Pending/Confirmed orders
 * move to Preparing only through accept_order (which sets the countdown),
 * so "Preparing" is deliberately not a direct choice here. The database
 * trigger enforces the same map.
 */
export function nextOrderStatuses(status: string): string[] {
  switch (status) {
    case "Pending":
    case "Confirmed":
      return ["Cancelled"];
    case "Preparing":
      return ["Ready", "Cancelled"];
    case "Ready":
      return ["Completed", "Cancelled"];
    default:
      return [];
  }
}

export function isAcceptableOrderStatus(status: string): boolean {
  return status === "Pending" || status === "Confirmed";
}
