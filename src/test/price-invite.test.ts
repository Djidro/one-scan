import { describe, expect, it } from "vitest";
import { productSchema } from "@/lib/management";
import { INVITE_LINK_MAX_USES, INVITE_LINK_MINUTES, inviteLinkStatus } from "@/lib/receipts";

const base = {
  restaurant_id: "11111111-1111-4111-8111-111111111111",
  name: "Spanish Latte",
  category: "Coffee",
  description: "",
  ingredients: [],
  allergens: [],
  dietary: [],
  available: true,
  image_url: "",
};

describe("menu item price is required", () => {
  it.each([0, -1, "", "0", null, undefined, Number.NaN])("rejects price %s", (price) => {
    const result = productSchema.safeParse({ ...base, price });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message).join(" ")).toMatch(/price greater than 0/i);
    }
  });

  it("accepts a real price, including 3-decimal OMR", () => {
    expect(productSchema.parse({ ...base, price: 2.8 }).price).toBe(2.8);
    expect(productSchema.parse({ ...base, price: "0.500" }).price).toBe(0.5);
  });
});

describe("waiter invite link rules", () => {
  it("expires in 20 minutes and works for one waiter only", () => {
    expect(INVITE_LINK_MINUTES).toBe(20);
    expect(INVITE_LINK_MAX_USES).toBe(1);
  });

  const created = Date.parse("2026-12-23T08:00:00Z");
  const link = {
    id: "l1",
    expires_at: new Date(created + INVITE_LINK_MINUTES * 60_000).toISOString(),
    max_uses: INVITE_LINK_MAX_USES,
    use_count: 0,
    revoked_at: null,
  };

  it("is active inside 20 minutes, expired after", () => {
    expect(inviteLinkStatus(link, created + 19 * 60_000)).toBe("active");
    expect(inviteLinkStatus(link, created + 20 * 60_000)).toBe("expired");
    expect(inviteLinkStatus(link, created + 21 * 60_000)).toBe("expired");
  });

  it("is dead after the one waiter joins", () => {
    expect(inviteLinkStatus({ ...link, use_count: 1 }, created + 60_000)).toBe("used up");
    expect(
      inviteLinkStatus(
        { ...link, use_count: 1, revoked_at: new Date(created).toISOString() },
        created + 60_000,
      ),
    ).toBe("revoked");
  });
});
