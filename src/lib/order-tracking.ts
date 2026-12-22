export type TrackedOrder = { id: string; number: number };

export const ORDER_PLACED_EVENT = "stampflow-order-placed";
const keyFor = (restaurantId: string) => `stampflow-last-order:${restaurantId}`;

export function rememberOrder(restaurantId: string, order: TrackedOrder) {
  try {
    localStorage.setItem(keyFor(restaurantId), JSON.stringify(order));
  } catch {
    /* storage optional */
  }
  window.dispatchEvent(new CustomEvent(ORDER_PLACED_EVENT, { detail: { restaurantId } }));
}

export function readTrackedOrder(restaurantId: string): TrackedOrder | null {
  try {
    const raw = localStorage.getItem(keyFor(restaurantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TrackedOrder>;
    if (typeof parsed.id === "string" && typeof parsed.number === "number")
      return { id: parsed.id, number: parsed.number };
  } catch {
    /* ignore */
  }
  return null;
}

export function clearTrackedOrder(restaurantId: string) {
  try {
    localStorage.removeItem(keyFor(restaurantId));
  } catch {
    /* ignore */
  }
}
