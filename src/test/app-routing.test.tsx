import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { sections } from "@/lib/management";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it.each(["/manage/qr-codes", "/manage/orders", "/manage/menu", "/manage/analytics", "/manage/receipts", "/manage/reports", "/auth", "/join"])(
    "matches %s instead of falling back to not found",
    (path) => {
      const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
      expect(router.matchRoutes(path).at(-1)?.routeId).toBe(path.startsWith("/manage") ? "/manage/$section" : path);
    },
  );
});

describe("Batch 2 sections", () => {
  it("registers receipts and reports so /manage/$section does not 404", () => {
    expect(sections.receipts).toBe("Receipts");
    expect(sections.reports).toBe("Reports");
  });
});
