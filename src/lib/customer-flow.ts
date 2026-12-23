// Pure customer-flow helpers (unit-tested): cart maths, saved-cart cleanup,
// menu search and the sign-in return path that must keep the table QR context.

export type CartItem = { id: string; quantity: number };

export const MAX_CART_QTY = 20;

/** Add/remove `delta` of one product. A first add honours the full delta
 *  (e.g. an AI recommendation of 3), capped at MAX_CART_QTY. */
export function addCartItem(cart: CartItem[], id: string, delta: number): CartItem[] {
  const existing = cart.find((i) => i.id === id);
  if (existing) {
    return cart
      .map((i) =>
        i.id === id ? { ...i, quantity: Math.min(MAX_CART_QTY, i.quantity + delta) } : i,
      )
      .filter((i) => i.quantity > 0);
  }
  return delta > 0 ? [...cart, { id, quantity: Math.min(MAX_CART_QTY, delta) }] : cart;
}

/** Clean a cart restored from localStorage: drop malformed/unavailable rows,
 *  merge duplicate ids (summing, capped) so totals never double-count. */
export function sanitizeSavedCart(raw: unknown, availableIds: ReadonlySet<string>): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, number>();
  for (const v of raw) {
    if (typeof v !== "object" || v === null) continue;
    const { id, quantity } = v as { id?: unknown; quantity?: unknown };
    if (typeof id !== "string" || !availableIds.has(id)) continue;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue;
    merged.set(id, Math.min(MAX_CART_QTY, (merged.get(id) ?? 0) + quantity));
  }
  return [...merged].map(([id, quantity]) => ({ id, quantity }));
}

export function matchesMenuSearch(
  product: { name: string; description?: string | null; category: string },
  search: string,
): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return `${product.name} ${product.description ?? ""} ${product.category}`
    .toLowerCase()
    .includes(q);
}

/** Return path after customer sign-in (e.g. for Menu AI). Keeps the table QR
 *  context so the customer lands back at their table, not "Collection". */
export function buildCustomerReturnPath(
  slug: string,
  opts: { qr?: string; table?: string; referralCode?: string },
): string {
  const params = new URLSearchParams();
  if (opts.qr) params.set("qr", opts.qr);
  if (opts.table) params.set("table", opts.table);
  if (opts.referralCode) params.set("ref", opts.referralCode);
  const qs = params.toString();
  return `/restaurant/${slug}${qs ? `?${qs}` : ""}`;
}
