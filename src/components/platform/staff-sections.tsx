import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Banknote,
  Coffee,
  CreditCard,
  Link2,
  Minus,
  Plus,
  Search,
  Share2,
  ShoppingCart,
  X,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/loyalty";
import { cartCount, filterPosProducts, posCategories, posTotal, shiftSummary } from "@/lib/staff";
import {
  inviteWaiter,
  removeWaiter,
  openShift,
  closeShift,
  placePosSale,
  createInviteLink,
  revokeInviteLink,
} from "@/lib/operations.functions";
import { inviteLinkStatus } from "@/lib/receipts";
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

function ProductImage({
  product,
  className,
}: {
  product: { name: string; category: string; image_url?: string | null };
  className: string;
}) {
  const [failed, setFailed] = useState(false);
  if (product.image_url && !failed)
    return (
      <img
        className={className}
        src={product.image_url}
        alt={product.name}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  return (
    <span className={`${className} pos-placeholder`} aria-hidden="true">
      <Coffee />
      <strong>{product.name.trim().charAt(0).toUpperCase() || "S"}</strong>
      <small>{product.category}</small>
    </span>
  );
}

export function SalesSection() {
  const { data, user, refresh } = useStaffData();
  const sale = useServerFn(placePosSale);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [table, setTable] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState<"cash" | "card">("cash");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [cartOpen, setCartOpen] = useState(false);
  const submittingRef = useRef(false);
  const cafeId = data?.restaurant.id;
  const prevCafeRef = useRef(cafeId);
  useEffect(() => {
    // Cart/table/customer belong to one cafe; never carry them into another.
    if (prevCafeRef.current && cafeId && prevCafeRef.current !== cafeId) {
      setQty({});
      setTable("");
      setCustomer("");
      setCartOpen(false);
    }
    if (cafeId) prevCafeRef.current = cafeId;
  }, [cafeId]);
  const products = useMemo(() => data?.products ?? [], [data?.products]);
  const categories = useMemo(() => posCategories(products), [products]);
  const visible = useMemo(
    () => filterPosProducts(products, category, search),
    [products, category, search],
  );
  const lines = products
    .filter((p) => p.available && (qty[p.id] ?? 0) > 0)
    .map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      image_url: p.image_url,
      price: Number(p.price),
      quantity: qty[p.id] ?? 0,
    }));
  const total = posTotal(lines);
  const count = cartCount(lines);
  const myShift = data?.shifts.find((s) => s.user_id === user?.id && s.status === "open");
  const currency = data?.restaurant.currency ?? "OMR";

  useEffect(() => {
    if (!cartOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCartOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cartOpen]);

  if (!data) return <p className="loading-state">Sign in to make sales.</p>;

  const changeQty = (id: string, delta: number) =>
    setQty((q) => ({ ...q, [id]: Math.min(20, Math.max(0, (q[id] ?? 0) + delta)) }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!myShift) {
      toast.error("Open your shift first to complete a sale.");
      return;
    }
    if (!lines.length || !data || submittingRef.current) return;
    submittingRef.current = true;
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
      setCartOpen(false);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sale failed");
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="pos-layout">
      {!myShift && (
        <section className="panel pos-shift-banner" role="status">
          <div>
            <h2 className="text-base font-semibold">Open your shift to sell</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              You can browse products and build a cart. Complete sale unlocks after opening your
              shift, so cash can be checked at close.
            </p>
          </div>
          <Button asChild>
            <Link to="/manage/$section" params={{ section: "shifts" }}>
              Go to Shifts
            </Link>
          </Button>
        </section>
      )}
      <section className="pos-catalogue" aria-label="Products">
        <div className="pos-toolbar">
          <label className="pos-search">
            <Search aria-hidden="true" />
            <input
              aria-label="Search products"
              placeholder="Search items…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <nav className="pos-categories" aria-label="Product categories">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                className={c === category ? "active" : ""}
                aria-pressed={c === category}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </nav>
        </div>
        {!visible.length && (
          <p className="pos-empty">
            {products.length ? "No products found." : "No menu items yet."}
          </p>
        )}
        <div className="pos-grid">
          {visible.map((p) => {
            const inCart = qty[p.id] ?? 0;
            return (
              <button
                key={p.id}
                type="button"
                className={`pos-card${inCart ? " selected" : ""}`}
                disabled={!p.available}
                aria-label={
                  p.available
                    ? `Add ${p.name}, ${money(Number(p.price), currency)}`
                    : `${p.name} sold out`
                }
                onClick={() => changeQty(p.id, 1)}
              >
                <span className="pos-card-media">
                  <ProductImage product={p} className="pos-card-image" />
                  {inCart > 0 && <span className="pos-qty-badge">{inCart}</span>}
                  {!p.available && <span className="pos-soldout">Sold out</span>}
                </span>
                <span className="pos-card-body">
                  <strong>{p.name}</strong>
                  <small>{p.category}</small>
                  <span className="pos-card-price">{money(Number(p.price), currency)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {cartOpen && (
        <button
          type="button"
          className="pos-cart-backdrop"
          aria-label="Close cart"
          onClick={() => setCartOpen(false)}
        />
      )}
      <form
        className={`pos-cart${cartOpen ? " open" : ""}`}
        onSubmit={submit}
        aria-label="Cart and checkout"
      >
        <div className="pos-cart-head">
          <h2>
            <ShoppingCart aria-hidden="true" /> Cart ({count})
          </h2>
          <div className="pos-cart-head-actions">
            {count > 0 && (
              <button type="button" onClick={() => setQty({})}>
                Clear
              </button>
            )}
            <button
              type="button"
              className="pos-cart-close"
              aria-label="Close cart"
              onClick={() => setCartOpen(false)}
            >
              <X />
            </button>
          </div>
        </div>
        <div className="pos-cart-lines">
          {!lines.length && <p className="pos-empty">Tap a product to add it.</p>}
          {lines.map((l) => (
            <div key={l.id} className="pos-cart-line">
              <ProductImage product={l} className="pos-cart-thumb" />
              <div className="pos-cart-line-info">
                <strong>{l.name}</strong>
                <small>{money(l.price, currency)} each</small>
                <span className="pos-stepper">
                  <button
                    type="button"
                    aria-label={`Remove one ${l.name}`}
                    onClick={() => changeQty(l.id, -1)}
                  >
                    <Minus />
                  </button>
                  <span aria-label={`Quantity ${l.quantity}`}>{l.quantity}</span>
                  <button
                    type="button"
                    aria-label={`Add one ${l.name}`}
                    onClick={() => changeQty(l.id, 1)}
                  >
                    <Plus />
                  </button>
                </span>
              </div>
              <strong className="pos-cart-line-total">
                {money(l.price * l.quantity, currency)}
              </strong>
            </div>
          ))}
        </div>
        <div className="pos-cart-foot">
          <p>
            <span>Subtotal</span>
            <span>{money(total, currency)}</span>
          </p>
          <p className="pos-total">
            <span>Total</span>
            <span>{money(total, currency)}</span>
          </p>
          <label>
            Table (optional)
            <input
              value={table}
              maxLength={40}
              onChange={(e) => setTable(e.target.value)}
              placeholder="Table 4 / Counter"
            />
          </label>
          <label>
            Customer name (optional)
            <input value={customer} maxLength={100} onChange={(e) => setCustomer(e.target.value)} />
          </label>
          <div className="pos-payment" role="group" aria-label="Payment method">
            {(["cash", "card"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={payment === m ? "active" : ""}
                aria-pressed={payment === m}
                onClick={() => setPayment(m)}
              >
                {m === "cash" ? <Banknote /> : <CreditCard />}
                {m === "cash" ? "Cash" : "Card"}
              </button>
            ))}
          </div>
          <Button className="pos-complete" disabled={busy || !lines.length || !myShift}>
            {busy
              ? "Saving…"
              : !myShift
                ? "Open shift to complete sale"
                : `Complete sale · ${money(total, currency)}`}
          </Button>
        </div>
      </form>

      <button
        type="button"
        className="pos-floating-cart"
        aria-expanded={cartOpen}
        aria-label={`Open cart, ${count} items, ${money(total, currency)}`}
        onClick={() => setCartOpen(true)}
      >
        <ShoppingCart aria-hidden="true" />
        <span>Cart ({count})</span>
        <strong>{money(total, currency)}</strong>
      </button>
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
    ? shiftSummary(data.orders, myShift.id, Number(myShift.opening_cash), data.refunds)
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
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Stat label="Orders" value={String(summary.orderCount)} />
              <Stat label="Total sales" value={money(summary.totalSales, currency)} />
              <Stat label="Cash sales" value={money(summary.cashSales, currency)} />
              <Stat label="Card sales" value={money(summary.cardSales, currency)} />
              <Stat label="Refunds" value={money(summary.totalRefunds, currency)} />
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
              {data.role === "owner" && s.status === "open" && s.user_id !== user?.id && (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    if (
                      window.confirm(
                        "Close this staff shift with the counted cash? They will not be able to sell on it after.",
                      )
                    )
                      void run(
                        () =>
                          close({
                            data: {
                              shift_id: s.id,
                              closing_cash: Number(fd.get("closing_cash")),
                              notes: "Closed by owner",
                            },
                          }),
                        "Staff shift closed",
                      );
                  }}
                >
                  <label className="text-xs">
                    Counted cash
                    <input
                      name="closing_cash"
                      type="number"
                      step="0.001"
                      min="0"
                      required
                      className="mt-1 w-32 rounded-md border border-border bg-background p-2 text-sm"
                    />
                  </label>
                  <Button size="sm" variant="outline" disabled={busy}>
                    Close staff shift
                  </Button>
                </form>
              )}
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
  const createLink = useServerFn(createInviteLink);
  const revokeLink = useServerFn(revokeInviteLink);
  const [busy, setBusy] = useState(false);
  // Plain invite token is shown once, right after creation. Only its
  // hash is stored, so an old link can never be shown again.
  const [lastLink, setLastLink] = useState<{ restaurantId: string; link: string } | null>(null);
  if (!data) return <p className="loading-state">Sign in to manage staff.</p>;
  if (data.role !== "owner")
    return <p className="loading-state">Only the owner can manage staff.</p>;

  async function run(work: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await work();
      toast.success(message);
      await refresh();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Staff update failed");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <section className="panel p-5">
        <h2 className="text-base font-semibold">Add waiter</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Waiter signs in with this email. They can make sales, manage orders, refund with a reason,
          and see receipts plus their own shift reports. They cannot see customers, staff or
          settings.
        </p>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const email = String(fd.get("email") ?? "");
            const form = e.currentTarget;
            void run(
              () => invite({ data: { restaurant_id: data.restaurant.id, email } }),
              "Waiter added",
            ).then((ok) => {
              if (ok) form.reset();
            });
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
        <h2 className="text-base font-semibold">Waiter invite link</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Create a link and share it (WhatsApp, etc.). The waiter signs in or creates an account,
          then joins <strong>this cafe only</strong> as a waiter. The link is shown once — copy it
          now. Anyone with the link can join until it expires, is used up, or you revoke it.
        </p>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            setBusy(true);
            void (async () => {
              try {
                const created = await createLink({
                  data: {
                    restaurant_id: data.restaurant.id,
                    valid_days: Number(fd.get("valid_days") ?? 7),
                    max_uses: Number(fd.get("max_uses") ?? 1),
                  },
                });
                setLastLink({
                  restaurantId: data.restaurant.id,
                  link: `${window.location.origin}/join?token=${created.token}`,
                });
                toast.success("Invite link created — copy it now, it is shown once");
                await refresh();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not create link");
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          <label className="text-xs">
            Expires in
            <select
              name="valid_days"
              defaultValue="7"
              className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
            >
              <option value="1">1 day</option>
              <option value="3">3 days</option>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
            </select>
          </label>
          <label className="text-xs">
            Max waiters
            <select
              name="max_uses"
              defaultValue="1"
              className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm"
            >
              <option value="1">1 waiter</option>
              <option value="3">3 waiters</option>
              <option value="5">5 waiters</option>
              <option value="10">10 waiters</option>
            </select>
          </label>
          <Button disabled={busy}>
            <Link2 /> Create invite link
          </Button>
        </form>
        {lastLink && lastLink.restaurantId === data.restaurant.id && (
          <div className="mt-4 grid gap-2 rounded-lg border border-border p-3">
            <input
              readOnly
              value={lastLink.link}
              aria-label="New waiter invite link"
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-md border border-border bg-background p-2 text-sm"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(lastLink.link)
                    .then(() => toast.success("Invite link copied"))
                    .catch(() => toast.error("Copy failed — select the link and copy it"));
                }}
              >
                Copy link
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const text = `Join ${data.restaurant.name} on StampFlow as a waiter: ${lastLink.link}`;
                  if (navigator.share) {
                    void navigator
                      .share({ title: "StampFlow waiter invite", text })
                      .catch(() => {});
                  } else {
                    void navigator.clipboard
                      .writeText(text)
                      .then(() => toast.success("Invite message copied"))
                      .catch(() => toast.error("Copy failed — select the link and copy it"));
                  }
                }}
              >
                <Share2 /> Share
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setLastLink(null)}>
                Hide
              </Button>
            </div>
          </div>
        )}
        <h3 className="mt-5 text-sm font-semibold">Invite links</h3>
        {!data.inviteLinks.length && (
          <p className="mt-2 text-sm text-muted-foreground">No invite links yet.</p>
        )}
        <div className="mt-3 grid gap-2">
          {data.inviteLinks.map((link) => {
            const status = inviteLinkStatus(link, Date.now());
            return (
              <div
                key={link.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
              >
                <span>
                  Created {new Date(link.created_at).toLocaleString()}{" "}
                  <small className="text-muted-foreground">
                    · {status} · used {link.use_count}/{link.max_uses} · expires{" "}
                    {new Date(link.expires_at).toLocaleString()}
                  </small>
                </span>
                {status === "active" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm("Revoke this invite link? It will stop working."))
                        void run(
                          () => revokeLink({ data: { id: link.id } }),
                          "Invite link revoked",
                        );
                    }}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            );
          })}
        </div>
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
