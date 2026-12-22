import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/loyalty";
import { posTotal, shiftSummary } from "@/lib/staff";
import {
  inviteWaiter,
  removeWaiter,
  openShift,
  closeShift,
  placePosSale,
} from "@/lib/operations.functions";
import { useSession, useWorkspace } from "./session";

function useStaffData() {
  const workspace = useWorkspace();
  const { user } = useSession();
  const qc = useQueryClient();
  const data = workspace.data;
  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["workspace"] });
  }
  return { workspace, user, data, refresh };
}

export function SalesSection() {
  const { data, user, refresh } = useStaffData();
  const sale = useServerFn(placePosSale);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [table, setTable] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState<"cash" | "card">("cash");
  const [busy, setBusy] = useState(false);
  const products = useMemo(
    () => (data?.products ?? []).filter((p) => p.available),
    [data?.products],
  );
  const lines = products
    .filter((p) => (qty[p.id] ?? 0) > 0)
    .map((p) => ({ id: p.id, name: p.name, price: Number(p.price), quantity: qty[p.id] ?? 0 }));
  const total = posTotal(lines);
  const myShift = data?.shifts.find((s) => s.user_id === user?.id && s.status === "open");
  const currency = data?.restaurant.currency ?? "OMR";

  if (!data) return <p className="loading-state">Sign in to make sales.</p>;
  if (!myShift)
    return (
      <section className="panel p-6">
        <h2 className="text-base font-semibold">Open your shift first</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Sales are recorded on your shift so cash can be checked at close.
        </p>
        <Button asChild className="mt-4">
          <Link to="/manage/$section" params={{ section: "shifts" }}>
            Go to Shifts
          </Link>
        </Button>
      </section>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!lines.length || !myShift || !data) return;
    setBusy(true);
    try {
      const number = await sale({
        data: {
          restaurant_id: data.restaurant.id,
          shift_id: myShift.id,
          cart: lines.map((l) => ({ id: l.id, quantity: l.quantity })),
          table_label: table,
          customer_name: customer,
          payment_method: payment,
        },
      });
      toast.success(`Sale #${number} done · ${money(total, currency)}`);
      setQty({});
      setTable("");
      setCustomer("");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sale failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <section className="panel p-4">
        <h2 className="mb-3 text-sm font-semibold">Tap items</h2>
        {!products.length && (
          <p className="text-sm text-muted-foreground">No available menu items yet.</p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {products.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              <div className="min-w-0">
                <strong className="block truncate text-sm">{p.name}</strong>
                <small className="text-muted-foreground">{money(Number(p.price), currency)}</small>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove ${p.name}`}
                  onClick={() => setQty((q) => ({ ...q, [p.id]: Math.max(0, (q[p.id] ?? 0) - 1) }))}
                >
                  −
                </Button>
                <span className="w-6 text-center text-sm">{qty[p.id] ?? 0}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Add ${p.name}`}
                  onClick={() =>
                    setQty((q) => ({ ...q, [p.id]: Math.min(20, (q[p.id] ?? 0) + 1) }))
                  }
                >
                  +
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>
      <form className="panel h-fit p-4" onSubmit={submit}>
        <h2 className="text-sm font-semibold">Sale</h2>
        {lines.map((l) => (
          <p key={l.id} className="mt-2 flex justify-between text-sm">
            <span>
              {l.quantity} × {l.name}
            </span>
            <span>{money(l.price * l.quantity, currency)}</span>
          </p>
        ))}
        <p className="mt-3 flex justify-between border-t border-border pt-3 font-semibold">
          <span>Total</span>
          <span>{money(total, currency)}</span>
        </p>
        <label className="mt-3 block text-xs">
          Table (optional)
          <input
            className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
            value={table}
            maxLength={40}
            onChange={(e) => setTable(e.target.value)}
            placeholder="Table 4 / Counter"
          />
        </label>
        <label className="mt-3 block text-xs">
          Customer name (optional)
          <input
            className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
            value={customer}
            maxLength={100}
            onChange={(e) => setCustomer(e.target.value)}
          />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(["cash", "card"] as const).map((m) => (
            <Button
              key={m}
              type="button"
              variant={payment === m ? "default" : "outline"}
              onClick={() => setPayment(m)}
            >
              {m === "cash" ? "Cash" : "Card"}
            </Button>
          ))}
        </div>
        <Button className="mt-4 w-full" disabled={busy || !lines.length}>
          {busy ? "Saving…" : `Complete sale · ${money(total, currency)}`}
        </Button>
      </form>
    </div>
  );
}

export function ShiftsSection() {
  const { data, user, refresh } = useStaffData();
  const open = useServerFn(openShift);
  const close = useServerFn(closeShift);
  const [busy, setBusy] = useState(false);
  if (!data) return <p className="loading-state">Sign in to see shifts.</p>;
  const currency = data.restaurant.currency;
  const myShift = data.shifts.find((s) => s.user_id === user?.id && s.status === "open");
  const summary = myShift
    ? shiftSummary(data.orders, myShift.id, Number(myShift.opening_cash))
    : null;

  async function run(work: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await work();
      toast.success(message);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Shift update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <section className="panel p-5">
        {myShift && summary ? (
          <>
            <h2 className="text-base font-semibold">Your shift is open</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Opened {new Date(myShift.opened_at).toLocaleString()} · Opening cash{" "}
              {money(Number(myShift.opening_cash), currency)}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Orders" value={String(summary.orderCount)} />
              <Stat label="Total sales" value={money(summary.totalSales, currency)} />
              <Stat label="Cash sales" value={money(summary.cashSales, currency)} />
              <Stat label="Card sales" value={money(summary.cardSales, currency)} />
            </div>
            <p className="mt-3 text-sm">
              Expected cash in drawer: <strong>{money(summary.expectedCash, currency)}</strong>
            </p>
            <form
              className="mt-4 grid gap-3 sm:grid-cols-[180px_1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                void run(
                  () =>
                    close({
                      data: {
                        shift_id: myShift.id,
                        closing_cash: Number(fd.get("closing_cash")),
                        notes: String(fd.get("notes") ?? ""),
                      },
                    }),
                  "Shift closed",
                );
              }}
            >
              <label className="text-xs">
                Closing cash counted
                <input
                  name="closing_cash"
                  type="number"
                  step="0.001"
                  min="0"
                  required
                  className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
                />
              </label>
              <label className="text-xs">
                Notes (optional)
                <input
                  name="notes"
                  maxLength={1000}
                  className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
                />
              </label>
              <Button className="self-end" disabled={busy}>
                Close shift
              </Button>
            </form>
          </>
        ) : (
          <>
            <h2 className="text-base font-semibold">Open shift</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Count the cash in the drawer, then start selling.
            </p>
            <form
              className="mt-4 flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                void run(
                  () =>
                    open({
                      data: {
                        restaurant_id: data.restaurant.id,
                        opening_cash: Number(fd.get("opening_cash")),
                      },
                    }),
                  "Shift opened",
                );
              }}
            >
              <label className="text-xs">
                Opening cash
                <input
                  name="opening_cash"
                  type="number"
                  step="0.001"
                  min="0"
                  defaultValue="0"
                  required
                  className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
                />
              </label>
              <Button disabled={busy}>Open shift</Button>
            </form>
          </>
        )}
      </section>
      <section className="panel p-5">
        <h2 className="text-sm font-semibold">
          {data.role === "owner" ? "All shifts" : "Your shifts"}
        </h2>
        {!data.shifts.length && (
          <p className="mt-2 text-sm text-muted-foreground">No shifts yet.</p>
        )}
        <div className="mt-3 grid gap-2">
          {data.shifts.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap justify-between gap-2 rounded-lg border border-border p-3 text-sm"
            >
              <span>
                {new Date(s.opened_at).toLocaleString()} · {s.status}
                {data.role === "owner" && s.user_id !== user?.id ? " · staff" : ""}
              </span>
              <span className="text-muted-foreground">
                {s.status === "closed"
                  ? `${s.order_count} orders · expected ${money(Number(s.expected_total ?? 0), currency)} · counted ${money(Number(s.closing_cash ?? 0), currency)}`
                  : `opening ${money(Number(s.opening_cash), currency)}`}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <small className="text-muted-foreground">{label}</small>
      <strong className="block text-base">{value}</strong>
    </div>
  );
}

export function StaffSection() {
  const { data, refresh } = useStaffData();
  const invite = useServerFn(inviteWaiter);
  const remove = useServerFn(removeWaiter);
  const [busy, setBusy] = useState(false);
  if (!data) return <p className="loading-state">Sign in to manage staff.</p>;
  if (data.role !== "owner")
    return <p className="loading-state">Only the owner can manage staff.</p>;

  async function run(work: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await work();
      toast.success(message);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Staff update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <section className="panel p-5">
        <h2 className="text-base font-semibold">Add waiter</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Waiter signs in with this email. They can make sales, edit menu, manage orders and
          open/close their shift. They cannot see sales reports, customers or settings.
        </p>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const email = String(fd.get("email") ?? "");
            void run(
              () => invite({ data: { restaurant_id: data.restaurant.id, email } }),
              "Waiter added",
            );
            e.currentTarget.reset();
          }}
        >
          <label className="text-xs">
            Waiter email
            <input
              name="email"
              type="email"
              required
              maxLength={255}
              className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
              placeholder="waiter@example.com"
            />
          </label>
          <Button disabled={busy}>Add waiter</Button>
        </form>
      </section>
      <section className="panel p-5">
        <h2 className="text-sm font-semibold">Waiters</h2>
        {!data.staff.length && (
          <p className="mt-2 text-sm text-muted-foreground">No waiters yet.</p>
        )}
        <div className="mt-3 grid gap-2">
          {data.staff.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
            >
              <span>
                {s.email}{" "}
                <small className="text-muted-foreground">
                  {s.user_id ? "· active" : "· waiting first sign-in"}
                </small>
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Remove waiter ${s.email}?`))
                    void run(() => remove({ data: { id: s.id } }), "Waiter removed");
                }}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
