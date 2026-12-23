import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/components/platform/dashboard";
import { pageHead } from "@/lib/loyalty";
import { SEO_TITLE, SEO_DESCRIPTION } from "@/lib/seo";
export const Route = createFileRoute("/")({
  head:()=>pageHead(SEO_TITLE,SEO_DESCRIPTION),
  component: Dashboard,
});
