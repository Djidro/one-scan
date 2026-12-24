import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cards = readFileSync("src/components/platform/order-cards.tsx", "utf8");
const management = readFileSync("src/components/platform/management.tsx", "utf8");

describe("order cards", () => {
  it("keeps Djidro's white card design and actions", () => {
    expect(cards).toContain("bg-white");
    expect(cards).toContain("Accept order");
    expect(cards).toContain("Mark ready");
    expect(cards).toContain("bg-amber-300");
  });
  it("is connected in management orders section", () => {
    expect(management).toContain("<OrderCards");
    expect(management).toContain("onAccept=");
    expect(management).toContain("onCancel=");
  });
});
