// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => {
  const builder: Record<string, unknown> = {};
  for (const k of ["middleware", "validator", "handler", "server", "client"]) builder[k] = () => builder;
  return { useServerFn: () => server, createServerFn: () => builder, createMiddleware: () => builder };
});
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => <a href="/" className={className}>{children}</a>,
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: "/manage/x" }),
}));
vi.mock("@/components/platform/session", () => ({
  useSession: () => ({ user: null, ready: true, demoMode: true, waiterDevice: null, selectRestaurant: vi.fn(), setDemoMode: vi.fn() }),
  useWorkspace: () => ({ data: undefined, isPending: false, error: null }),
}));
vi.mock("@/lib/offline-queue", () => ({
  enqueueItem: server, enqueueSale: server, syncPending: server, listPending: server,
  isNetworkError: () => false, retryDelayMs: () => 0, pendingCloseIds: () => new Set(), pendingOpenShift: () => null,
}));
vi.mock("@/lib/scan", () => ({ recordScan: server }));

import { Management } from "@/components/platform/management";
import { CustomerExperience } from "@/components/platform/customer";
import { demoWorkspace } from "@/lib/demo-data";
import { demoPublicRestaurant } from "@/lib/loyalty";
import type { Section } from "@/lib/management";

const show = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const sample: [Section, RegExp][] = [
  ["sales", /Truffle Tagliatelle/], ["shifts", /Current shift/], ["receipts", /completed sales/],
  ["reports", /One croissant was not served/], ["staff", /Ahmed/], ["customers", /Olivia Martinez/],
  ["qr-codes", /Table 07/], ["menu", /Tiramisu/], ["orders", /Order #842/], ["rewards", /BC-COFFEE/],
  ["campaigns", /Weekend brunch/], ["automation", /Reward reminder/], ["referrals", /OLIVIA10/],
  ["feedback", /Best tiramisu/], ["analytics", /Audit history/], ["settings", /Café details/],
];

beforeEach(() => { server.mockClear(); vi.stubGlobal("confirm", () => true); window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn(); localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("demo sections", () => {
  it.each(sample)("%s shows sample content and a way back", (section, text) => {
    show(<Management section={section} />);
    expect(document.body.textContent).toMatch(text);
    expect(document.body.textContent).toContain("Back to Overview");
    expect(document.body.textContent).not.toMatch(/Sign in to (use|see|make|manage)/);
    expect(server).not.toHaveBeenCalled();
  });

  it("order totals equal their items", () => {
    for (const o of demoWorkspace.orders) {
      const items = o.items as unknown as { price: number; quantity: number }[];
      expect(items.reduce((n, i) => n + i.price * i.quantity, 0) - Number(o.discount)).toBe(Number(o.total));
    }
  });

  it("POS sale stays local", () => {
    show(<Management section="sales" />);
    fireEvent.click(screen.getByRole("button", { name: /^Add Croissant/ }));
    fireEvent.click(screen.getByRole("button", { name: /Complete sale/ }));
    expect(server).not.toHaveBeenCalled();
    expect(screen.getByText("Tap a product to add it.")).toBeTruthy();
  });

  it("receipt detail opens and returns", () => {
    show(<Management section="receipts" />);
    fireEvent.click(screen.getByRole("button", { name: "View receipt 840" }));
    expect(screen.getByRole("button", { name: /Refund \(sample only\)/ })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: /Back to receipts/ }));
    expect(screen.queryByRole("button", { name: /Back to receipts/ })).toBeNull();
  });
});

describe("demo customer view", () => {
  const data = demoPublicRestaurant() as never;
  it("cart and privacy have Back, and browser Back closes them", () => {
    show(<CustomerExperience data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Add Croissant" }));
    fireEvent.click(screen.getByRole("button", { name: /View cart/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back to menu" }));
    expect(screen.queryByText("Your bag")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Privacy & terms" }));
    fireEvent(window, new PopStateEvent("popstate"));
    expect(screen.queryByText("Reward terms")).toBeNull();
    expect(server).not.toHaveBeenCalled();
  });
  it.each(["Your gift and rewards", "Your account and rewards", "View Croissant"])("%s dialog has Back", (name) => {
    show(<CustomerExperience data={data} />);
    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
