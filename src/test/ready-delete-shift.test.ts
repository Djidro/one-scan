import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canNotifyOrders, hasOpenShift } from "@/lib/order-alert";

const read = (p: string) => readFileSync(p, "utf8");
const migration = read("supabase/migrations/20261224190000_ready_delete_shift_notifications.sql");

describe("order notifications waiter-only + open shift", () => {
  it("owner never notified, waiter only with open shift", () => {
    expect(canNotifyOrders("owner", false, [{ status: "open" }])).toBe(false);
    expect(canNotifyOrders("waiter", false, [{ status: "open" }])).toBe(true);
    expect(canNotifyOrders("waiter", false, [{ status: "closed" }])).toBe(false);
    expect(canNotifyOrders(undefined, true, [{ status: "open" }])).toBe(true);
    expect(hasOpenShift(undefined)).toBe(false);
  });
  it("shell gates ring/toast/bell on notifyOrders/waiter", () => {
    const shell = read("src/components/platform/shell.tsx");
    expect(shell).toContain("canNotifyOrders(role,deviceOnly,workspace.data?.shifts)");
    expect(shell).toContain("fresh.length&&notifyOrders");
    expect(shell).toContain("{waiter&&<>");
  });
});

describe("ready status persistence", () => {
  it("RPCs return and verify saved status", () => {
    expect(migration).toContain("update_order_status");
    expect(migration).toContain("RETURNING ord.status INTO v_status");
    expect(read("src/lib/operations.functions.ts")).toContain("saved===data.status");
    expect(read("src/lib/waiter.functions.ts")).toContain("saved !== data.status");
  });
  it("client cancels stale refetch and rolls back on failure", () => {
    const m = read("src/components/platform/management.tsx");
    expect(m).toContain("cancelQueries({queryKey:['workspace']})");
    expect(m).toContain("if(before)optimisticOrder(id,before)");
  });
});

describe("delete restaurant + shift closed + back button", () => {
  it("delete is owner-only, name-confirmed, deletes related data", () => {
    expect(migration).toContain("Only the cafe owner can delete this cafe");
    expect(migration).toContain("Type the cafe name exactly");
    expect(migration).toContain("column_name = 'restaurant_id'");
    expect(read("src/components/platform/management.tsx")).toContain("Delete permanently");
  });
  it("shift closed blocks customer orders and accepting", () => {
    expect(migration).toContain("orders_shift_guard");
    expect(migration).toContain("Cafe is closed");
    expect(migration).toContain("Shift is closed. Open the shift to accept orders.");
    expect(migration).toContain("shift_open boolean");
    expect(read("src/components/platform/customer.tsx")).toContain("shift_open===false");
  });
  it("sign-in has clear Back button", () => {
    const auth = read("src/routes/auth.tsx");
    expect(auth).toContain("ArrowLeft");
    expect(auth).toContain("window.history.back()");
  });
});

describe("migration live-DB guards", () => {
  it("optional tables guarded, admin_notifications adapted", () => {
    expect(migration).toContain("to_regclass('public.' || t)");
    expect(migration).toContain(
      "'notifications','shift_assignments','account_deletion_log','user_deletion_log'",
    );
    expect(migration).toContain("to_regclass('public.admin_notifications')");
    expect(migration).toContain("CREATE TABLE public.admin_notifications");
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS telegram_sent_at");
    expect(migration).toContain("UPDATE public.admin_notifications SET restaurant_id = NULL");
    expect(migration).toContain("to_regclass('public.shifts')");
    expect(migration).toContain("to_regclass('public.audit_logs')");
    expect(migration).not.toContain("DELETE FROM public.notifications");
    expect(migration).not.toContain("DELETE FROM public.shift_assignments WHERE restaurant_id");
    expect(migration).not.toContain("public.account_deletion_log WHERE");
    expect(migration).not.toContain("DELETE FROM public.user_deletion_log");
    expect(migration).not.toContain("public.user_deletion_log WHERE");
    // every core/optional reference is guarded, re-run is idempotent
    expect(migration).toContain("to_regclass('public.orders')");
    expect(migration).toContain("to_regclass('public.restaurants')");
    expect(migration).toContain("to_regclass('storage.objects')");
    expect(migration).toContain("to_regprocedure('auth.uid()')");
    expect(migration).toContain("to_regprocedure('public.is_restaurant_member(uuid)')");
    expect(migration).toContain("to_regprocedure('public.waiter_device_staff(text)')");
    expect(migration).not.toContain("DECLARE o public.orders");
    expect(migration).not.toContain("DECLARE r public.restaurants");
  });
});

describe("2026-12-30 live test fixes", () => {
  it("accept timestamp is not compared to Preparing, workspace refetched", () => {
    const m = read("src/components/platform/management.tsx");
    expect(m).toContain("verify=true");
    expect(m).toContain("orderAcceptFn({data}),false)");
    expect(m).toContain("invalidateQueries({queryKey:['workspace']});return saved");
  });
  it("ready and open shift have direct verified fallbacks", () => {
    const ops = read("src/lib/operations.functions.ts");
    expect(ops).toContain("from('orders').update({status:data.status})");
    expect(ops).toContain("from('shifts').insert(");
    expect(ops).toContain("Shift is closed. Open the shift to accept orders.");
  });
  it("customer orders check open shift before placing", () => {
    const p = read("src/lib/platform.functions.ts");
    expect(p).toContain("restaurant_shift_open");
    expect(p).toContain("pubRow.shift_open===false");
    expect(read("supabase/migrations/20261230180000_ready_shift_guard_reassert.sql")).toContain("orders_shift_guard");
  });
});
