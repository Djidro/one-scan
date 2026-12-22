import type { Section } from "./management";

export type WorkspaceRole = "owner" | "waiter";

/** Sections a waiter may open. Everything else is owner-only. */
export const WAITER_SECTIONS: Section[] = ["sales", "orders", "menu", "shifts"];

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

export type ShiftSummary = {
  orderCount: number;
  totalSales: number;
  cashSales: number;
  cardSales: number;
  expectedCash: number;
};

/** Summary of completed POS sales on one shift. Expected cash = opening + cash sales. */
export function shiftSummary(
  orders: ShiftOrder[],
  shiftId: string,
  openingCash: number,
): ShiftSummary {
  const mine = orders.filter((o) => o.shift_id === shiftId && o.status === "Completed");
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const cashSales = round3(
    mine.filter((o) => o.payment_method === "cash").reduce((n, o) => n + Number(o.total), 0),
  );
  const cardSales = round3(
    mine.filter((o) => o.payment_method === "card").reduce((n, o) => n + Number(o.total), 0),
  );
  const totalSales = round3(mine.reduce((n, o) => n + Number(o.total), 0));
  return {
    orderCount: mine.length,
    totalSales,
    cashSales,
    cardSales,
    expectedCash: round3(openingCash + cashSales),
  };
}

export function posTotal(lines: { price: number; quantity: number }[]): number {
  return Math.round(lines.reduce((n, l) => n + l.price * l.quantity, 0) * 1000) / 1000;
}
