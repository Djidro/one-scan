import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMO_SLUG, demoPublicRestaurant } from "@/lib/loyalty";

const read = (f: string) => readFileSync(f, "utf8");

describe("demo Customer view (bella-casa)", () => {
  it("static demo menu exists without a database restaurant", () => {
    const demo = demoPublicRestaurant();
    expect(DEMO_SLUG).toBe("bella-casa");
    expect(demo.restaurant.slug).toBe("bella-casa");
    expect(demo.restaurant.name).toBe("Bella Casa");
    expect(demo.restaurant.shift_open).toBe(true);
    expect(demo.products.length).toBeGreaterThan(0);
    expect(demo.products.every((p) => p.available && p.price > 0)).toBe(true);
  });

  it("demo restaurant carries no phone number for the footer", () => {
    expect(demoPublicRestaurant().restaurant.phone).toBeNull();
    const customer = read("src/components/platform/customer.tsx");
    expect(customer).not.toContain("tel:${r.phone}");
    expect(customer).toContain("Powered by StampFlow");
  });

  it("public lookup falls back to demo only for bella-casa", () => {
    const platform = read("src/lib/platform.functions.ts");
    expect(platform).toContain("data.slug===DEMO_SLUG?demoPublicRestaurant()");
    // unknown real restaurants still return not-found
    expect(platform).toContain("{restaurant:null,products:[]}");
  });

  it("demo order confirms locally, never writes to the database", () => {
    const customer = read("src/components/platform/customer.tsx");
    expect(customer).toContain("r.slug==='bella-casa'");
    expect(customer).toContain("Demo order placed. Sample data only.");
  });

  it("shell Customer view link points at the demo slug in demo mode", () => {
    expect(read("src/components/platform/shell.tsx")).toContain(
      "slug:restaurant?.slug??'bella-casa'",
    );
  });
});
