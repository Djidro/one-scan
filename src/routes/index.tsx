import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/components/platform/dashboard";
import { pageHead } from "@/lib/loyalty";
export const Route = createFileRoute("/")({
  head:()=>pageHead('Restaurant overview','Monitor restaurant customer growth, rewards, orders and engagement with StampFlow.'),
  component: Dashboard,
});
