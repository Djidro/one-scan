import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Banknote,
  BarChart3,
  Clock,
  Coins,
  Layers,
  RotateCcw,
  ShoppingBag,
  ChevronDown,
  ChevronUp,
  Coffee,
  CreditCard,
  Link2,
  Minus,
  Plus,
  Search,
  Share2,
  ShoppingCart,
  ArrowLeft,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/loyalty";
import { cartCount, filterPosProducts, posCategories, posTotal, shiftSummary } from "@/lib/staff";
import { removeWaiter, openShift, closeShift, placePosSale } from "@/lib/operations.functions";
import {
  createWaiterPinLink,
  reissueWaiterPinLink,
  revokeWaiterDevice,
  waiterCloseShift,
  waiterOpenShift,
  waiterPlacePosSale,
} from "@/lib/waiter.functions";
import { WAITER_LINK_MINUTES } from "@/lib/waiter-device";
import { useSession, useWorkspace } from "./session";
import { BackButton, useBackClose } from "./back";
import { demoWorkspace } from "@/lib/demo-data";
import { enqueueItem, enqueueSale, listPending, syncPending, retryDelayMs, pendingOpenShift, pendingCloseIds, isNetworkError, type OfflineItem, type OfflineSale } from "@/lib/offline-queue";
import { PhotoFrame } from "./photo-frame";

function useStaffData() {
  const workspace = useWorkspace();
  const { user, waiterDevice, demoMode } = useSession();
  const qc = useQueryClient();
  const demo = demoMode && !user && !waiterDevice && !workspace.data;
  const data = demo ? demoWorkspace : workspace.data;
  const userId = demo ? "demo-owner" : user?.id;
  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["workspace"] });
  }
  return { workspace, user, waiterDevice, data, refresh, demo, userId };
}

function ProductImage({
  product,
  className,
}: {
  product: { name: string; category: string; image_url?: string | null };
  className: string;
}) {
  const [failed, setFailed] = useState(false);
  if (product.image_url && !failed && className === "pos-card-image")
    return <PhotoFrame className={className} src={product.image_url} alt={product.name} onError={() => setFailed(true)} />;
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


export function OfflineStatus({ pending, syncing }: { pending: number; syncing: boolean }) {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener("online", on); window.addEventListener("offline", off); return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); }; }, []);
  const label = syncing ? "Syncing" : online ? "Online" : "Offline";
  return <div className={`offline-status ${label.toLowerCase()}`} role="status"><span className="offline-dot" />{label}{pending > 0 ? ` · ${pending} pending to sync` : ""}</div>;
}

/** Shared offline queue: syncs shift-open -> sales -> shift-close on reconnect. */
function useOfflineQueue() {
  const { data, user, waiterDevice, refresh, demo } = useStaffData();
  const sale = useServerFn(placePosSale);
  const deviceSale = useServerFn(waiterPlacePosSale);
  const open = useServerFn(openShift);
  const close = useServerFn(closeShift);
  const deviceOpen = useServerFn(waiterOpenShift);
  const deviceClose = useServerFn(waiterCloseShift);
  const [pending, setPending] = useState<OfflineItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const actor = user?.id ?? `waiter:${waiterDevice?.restaurantId ?? ""}`;
  const sendItem = async (i: OfflineItem) => {
    if (i.kind === "shift-open")
      return i.device_token
        ? deviceOpen({ data: { device_token: i.device_token, opening_cash: i.opening_cash, shift_id: i.id, opened_at: new Date(i.created_at).toISOString() } })
        : open({ data: { restaurant_id: i.restaurant_id, opening_cash: i.opening_cash, shift_id: i.id, opened_at: new Date(i.created_at).toISOString() } });
    if (i.kind === "shift-close")
      return i.device_token
        ? deviceClose({ data: { device_token: i.device_token, shift_id: i.shift_id, closing_cash: i.closing_cash, notes: i.notes, closed_at: new Date(i.created_at).toISOString() } })
        : close({ data: { shift_id: i.shift_id, closing_cash: i.closing_cash, notes: i.notes, closed_at: new Date(i.created_at).toISOString() } });
    return i.device_token
      ? deviceSale({ data: { device_token: i.device_token, shift_id: i.shift_id, cart: i.cart, table_label: i.table_label, customer_name: i.customer_name, payment_method: i.payment_method, request_key: i.id } })
      : sale({ data: { restaurant_id: i.restaurant_id, shift_id: i.shift_id, cart: i.cart, table_label: i.table_label, customer_name: i.customer_name, payment_method: i.payment_method, request_key: i.id } });
  };
  useEffect(() => {
    if (demo) return; // never read or sync the real offline queue from the demo
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      const items = await listPending(); setPending(items);
      if (!items.length || !navigator.onLine) return;
      setSyncing(true);
      const r = await syncPending(sendItem); setSyncing(false);
      setPending(await listPending());
      if (r.synced) { toast.success(`${r.synced} offline item${r.synced > 1 ? "s" : ""} synced`); await refresh(); }
      if (r.remaining) timer = setTimeout(run, retryDelayMs(Math.max(0, ...items.map((x) => x.attempts))));
    };
    void run();
    window.addEventListener("online", run); window.addEventListener("stampflow-offline-queue", run);
    return () => { clearTimeout(timer); window.removeEventListener("online", run); window.removeEventListener("stampflow-offline-queue", run); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);
  return { pending, syncing, actor, sendItem, setPending };
}

export function SalesSection() {
  const { data, user, waiterDevice, refresh, demo, userId } = useStaffData();
  const sale = useServerFn(placePosSale);
  const deviceSale = useServerFn(waiterPlacePosSale);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [table, setTable] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState<"cash" | "card">("cash");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [cartOpen, setCartOpen] = useState(false);
  const submittingRef = useRef(false);
  const { pending, syncing, actor, sendItem } = useOfflineQueue();
  const pendingCount = pending.length;
  const sendOffline = sendItem;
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
  const closedPending = pendingCloseIds(pending);
  const realShift = data?.shifts.find((s) => s.status === "open" && !closedPending.has(s.id) && (waiterDevice && !user ? !!s.staff_id : s.user_id === userId));
  const localShift = data ? pendingOpenShift(pending, data.restaurant.id, actor) : null;
  const myShift = realShift ?? (localShift ? { id: localShift.id, opening_cash: localShift.opening_cash, opened_at: new Date(localShift.created_at).toISOString(), status: "open" } : undefined);
  const currency = data?.restaurant.currency ?? "OMR";

  useEffect(() => {
    if (!cartOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCartOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cartOpen]);

  useBackClose(cartOpen, () => setCartOpen(false));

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
    if (demo) {
      toast.success(`Demo sale · ${money(total, currency)} · sample only, nothing saved`);
      setQty({});
      setCartOpen(false);
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    try {
      const cart = lines.map((l) => ({ id: l.id, quantity: l.quantity }));
      const offlineSale: OfflineSale = { id: crypto.randomUUID(), kind: "pos-sale", restaurant_id: data.restaurant.id, shift_id: myShift.id, cart, table_label: table, customer_name: customer, payment_method: payment, total, actor, ...(waiterDevice && !user ? { device_token: waiterDevice.token } : {}), created_at: Date.now(), attempts: 0 };
      if (!navigator.onLine) {
        await enqueueSale(offlineSale);
        toast.success(`Saved offline · ${money(total, currency)} · will sync when online`);
      } else {
        try {
          const number = await sendOffline(offlineSale);
          toast.success(`Sale #${number} done · ${money(total, currency)}`);
        } catch (err) {
          if (isNetworkError(err) || localShift) {
            await enqueueSale(offlineSale);
            toast.success(`Saved offline · ${money(total, currency)} · will sync when online`);
          } else throw err;
        }
      }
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
      <OfflineStatus pending={pendingCount} syncing={syncing} />
      {localShift && !realShift && (<section className="panel pos-shift-banner" role="status"><div><h2 className="text-base font-semibold">Offline shift open</h2><p className="mt-1 text-sm text-muted-foreground">Saved on this device. Sales work now and sync when internet returns.</p></div></section>)}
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
              className="pos-cart-close back-btn"
              aria-label="Close cart"
              onClick={() => setCartOpen(false)}
            >
              <ArrowLeft aria-hidden="true" /> Back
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
  const { data, user, waiterDevice, refresh, demo, userId } = useStaffData();
  const open = useServerFn(openShift);
  const close = useServerFn(closeShift);
  const deviceOpen = useServerFn(waiterOpenShift);
  const deviceClose = useServerFn(waiterCloseShift);
  const deviceOnly = !!waiterDevice && !user;
  const [busy, setBusy] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { pending, syncing, actor } = useOfflineQueue();
  if (!data) return <p className="loading-state">Sign in to see shifts.</p>;
  const currency = data.restaurant.currency;
  const closedPending = pendingCloseIds(pending);
  const realShift = data.shifts.find((s) => s.status === "open" && !closedPending.has(s.id) && (deviceOnly ? !!s.staff_id : s.user_id === userId));
  const localShift = pendingOpenShift(pending, data.restaurant.id, actor);
  const myShift = realShift ?? (localShift ? { id: localShift.id, opening_cash: localShift.opening_cash, opened_at: new Date(localShift.created_at).toISOString(), status: "open" as const, user_id: user?.id ?? null, staff_id: null } : undefined);
  const pendingSales = pending.filter((i): i is OfflineSale => i.kind === "pos-sale" && i.shift_id === myShift?.id);
  const baseSummary = myShift ? shiftSummary(data.orders, myShift.id, Number(myShift.opening_cash), data.refunds) : null;
  const summary = baseSummary ? {
    ...baseSummary,
    orderCount: baseSummary.orderCount + pendingSales.length,
    totalSales: baseSummary.totalSales + pendingSales.reduce((a, x) => a + x.total, 0),
    cashSales: baseSummary.cashSales + pendingSales.filter((x) => x.payment_method === "cash").reduce((a, x) => a + x.total, 0),
    cardSales: baseSummary.cardSales + pendingSales.filter((x) => x.payment_method === "card").reduce((a, x) => a + x.total, 0),
    expectedCash: baseSummary.expectedCash + pendingSales.filter((x) => x.payment_method === "cash").reduce((a, x) => a + x.total, 0),
  } : null;
  const devicePart = deviceOnly ? { device_token: waiterDevice.token } : {};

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

  async function openShiftOffline(openingCash: number) {
    await enqueueItem({ id: crypto.randomUUID(), kind: "shift-open", restaurant_id: data!.restaurant.id, opening_cash: openingCash, actor, ...devicePart, created_at: Date.now(), attempts: 0 });
    toast.success("Shift opened offline · saved on this device, will sync when online");
  }
  async function closeShiftOffline(shiftId: string, closingCash: number, notes: string) {
    await enqueueItem({ id: crypto.randomUUID(), kind: "shift-close", restaurant_id: data!.restaurant.id, shift_id: shiftId, closing_cash: closingCash, notes, actor, ...devicePart, created_at: Date.now(), attempts: 0 });
    toast.success("Shift closed offline · saved on this device, will sync when online");
  }

  return (
    <div className="grid gap-4">
      <OfflineStatus pending={pending.length} syncing={syncing} />
      <section className="panel shift-panel">
        {myShift && summary ? (
          <>
            <div className="shift-head"><span className="shift-head-icon"><Clock /></span><div><h2>Current shift <span className="shift-open-badge">● {localShift && !realShift ? "Open · pending sync" : "Open"}</span></h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Opened {new Date(myShift.opened_at).toLocaleString()} · Opening cash{" "}
              {money(Number(myShift.opening_cash), currency)}
            </p></div></div>
            <div className="shift-stats">
              <Stat label="Orders" value={String(summary.orderCount)} icon={<ShoppingBag />} />
              <Stat label="Total sales" value={money(summary.totalSales, currency)} icon={<BarChart3 />} />
              <Stat label="Cash sales" value={money(summary.cashSales, currency)} icon={<Coins />} />
              <Stat label="Card sales" value={money(summary.cardSales, currency)} icon={<CreditCard />} />
              <Stat label="Refunds" value={money(summary.totalRefunds, currency)} icon={<RotateCcw />} />
            </div>
            <p className="shift-expected"><Coins /> Expected cash in drawer: <strong>{money(summary.expectedCash, currency)}</strong>
            </p>
            <form
              className="shift-close-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (demo) return;
                const fd = new FormData(e.currentTarget);
                const closingCash = Number(fd.get("closing_cash"));
                const notes = String(fd.get("notes") ?? "");
                if (!navigator.onLine || localShift) { void closeShiftOffline(myShift.id, closingCash, notes); return; }
                setBusy(true);
                void (deviceOnly
                  ? deviceClose({ data: { device_token: waiterDevice.token, shift_id: myShift.id, closing_cash: closingCash, notes } })
                  : close({ data: { shift_id: myShift.id, closing_cash: closingCash, notes } }))
                  .then(async () => { toast.success("Shift closed"); await refresh(); })
                  .catch(async (err) => { if (isNetworkError(err)) await closeShiftOffline(myShift.id, closingCash, notes); else toast.error(err instanceof Error ? err.message : "Shift update failed"); })
                  .finally(() => setBusy(false));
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
              <Button className="shift-close-btn" disabled={demo || busy}>
                {demo ? "Close shift (sample only)" : "Close shift"}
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
                const openingCash = Number(fd.get("opening_cash"));
                if (!navigator.onLine) { void openShiftOffline(openingCash); return; }
                setBusy(true);
                void (deviceOnly
                  ? deviceOpen({ data: { device_token: waiterDevice.token, opening_cash: openingCash } })
                  : open({ data: { restaurant_id: data.restaurant.id, opening_cash: openingCash } }))
                  .then(async () => { toast.success("Shift opened"); await refresh(); })
                  .catch(async (err) => { if (isNetworkError(err)) await openShiftOffline(openingCash); else toast.error(err instanceof Error ? err.message : "Shift update failed"); })
                  .finally(() => setBusy(false));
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
      <section className="panel shift-panel">
        <h2 className="shift-list-title"><Layers /> 
          {data.role === "owner" ? "All shifts" : "Your shifts"}
        </h2>
        {!data.shifts.length && (
          <p className="mt-2 text-sm text-muted-foreground">No shifts yet.</p>
        )}
        <div className="mt-3 grid gap-2">
          {data.shifts.map((s) => { const closedSummary = s.status === "closed" ? shiftSummary(data.orders, s.id, Number(s.opening_cash), data.refunds) : null; const shiftOrders = data.orders.filter((o) => o.shift_id === s.id); const variance = s.closing_cash != null && s.expected_total != null ? Math.round((Number(s.closing_cash) - Number(s.expected_total)) * 1000) / 1000 : null; const expanded = expandedId === s.id; return (
            <div
              key={s.id}
              className="shift-row"
            >
              <span><Clock /> {new Date(s.opened_at).toLocaleString()} · {s.status}
                {data.role === "owner" && s.user_id !== userId ? " · staff" : ""}
              </span>
              <span className="text-muted-foreground">
                {s.status === "closed"
                  ? `${s.order_count} orders · expected ${money(Number(s.expected_total ?? 0), currency)} · counted ${money(Number(s.closing_cash ?? 0), currency)}`
                  : `opening ${money(Number(s.opening_cash), currency)}`}
              </span>
              {s.status === "closed" && (
                <Button size="sm" variant="outline" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : s.id)}>
                  {expanded ? <ChevronUp /> : <ChevronDown />} {expanded ? "Hide records" : "View records"}
                </Button>
              )}
              {s.status === "closed" && expanded && closedSummary && (
                <div className="shift-detail">
                  <div className="shift-stats">
                    <Stat label="Orders" value={String(closedSummary.orderCount)} icon={<ShoppingBag />} />
                    <Stat label="Total sales" value={money(closedSummary.totalSales, currency)} icon={<BarChart3 />} />
                    <Stat label="Cash sales" value={money(closedSummary.cashSales, currency)} icon={<Coins />} />
                    <Stat label="Card sales" value={money(closedSummary.cardSales, currency)} icon={<CreditCard />} />
                    <Stat label="Refunds" value={money(closedSummary.totalRefunds, currency)} icon={<RotateCcw />} />
                  </div>
                  <div className="shift-detail-grid">
                    <span>Opened<strong>{new Date(s.opened_at).toLocaleString()}</strong></span>
                    <span>Closed<strong>{s.closed_at ? new Date(s.closed_at).toLocaleString() : "—"}</strong></span>
                    <span>Opening cash<strong>{money(Number(s.opening_cash), currency)}</strong></span>
                    <span>Expected cash<strong>{money(Number(s.expected_total ?? closedSummary.expectedCash), currency)}</strong></span>
                    <span>Closing cash counted<strong>{money(Number(s.closing_cash ?? 0), currency)}</strong></span>
                    <span>Variance<strong>{variance == null ? "—" : `${variance > 0 ? "+" : ""}${money(variance, currency)}`}</strong></span>
                  </div>
                  {s.notes && <p className="shift-detail-notes">Notes: {s.notes}</p>}
                  <h3 className="shift-detail-orders-title">Orders ({shiftOrders.length})</h3>
                  {!shiftOrders.length && <p className="text-sm text-muted-foreground">No orders recorded on this shift.</p>}
                  <div className="grid gap-2">
                    {shiftOrders.map((o) => (
                      <div key={o.id} className="shift-order-row">
                        <span>#{o.number} · {new Date(o.created_at).toLocaleString()}{o.table_number ? ` · Table ${o.table_number}` : ""}{o.customer_name ? ` · ${o.customer_name}` : ""}</span>
                        <span>{o.status}{o.payment_method ? ` · ${o.payment_method}` : ""} · <strong>{money(Number(o.total), currency)}</strong></span>
                      </div>
                    ))}
                  </div>
                  <BackButton label="Back to shifts" onClick={() => setExpandedId(null)} />
                </div>
              )}
              {data.role === "owner" && s.status === "open" && s.user_id !== userId && (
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
          ); })}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="shift-stat">
      {icon && <span className="shift-stat-icon">{icon}</span>}
      <span><small>{label}</small><strong>{value}</strong></span>
    </div>
  );
}

export function StaffSection() {
  const { data, refresh, demo } = useStaffData();
  const remove = useServerFn(removeWaiter);
  const createWaiter = useServerFn(createWaiterPinLink);
  const reissue = useServerFn(reissueWaiterPinLink);
  const revokeDevice = useServerFn(revokeWaiterDevice);
  const [busy, setBusy] = useState(false);
  const [lastLink, setLastLink] = useState<{ restaurantId: string; link: string; name: string } | null>(null);
  if (!data) return <p className="loading-state">Sign in to manage staff.</p>;
  if (data.role !== "owner") return <p className="loading-state">Only the owner can manage staff.</p>;
  const devices = (data.waiterDevices ?? []) as {
    id: string; staff_id: string; kind: string; device_label: string;
    created_at: string; expires_at: string; revoked_at: string | null;
    used_at: string | null; last_seen_at: string | null;
  }[];
  const staffName = new Map(data.staff.map((s) => [s.id, s.display_name || s.email || "Waiter"]));

  async function run(work: () => Promise<unknown>, message: string) {
    setBusy(true);
    try { await work(); toast.success(message); await refresh(); return true; }
    catch (err) { toast.error(err instanceof Error ? err.message : "Staff update failed"); return false; }
    finally { setBusy(false); }
  }

  return (
    <fieldset disabled={demo} className="demo-fieldset"><div className="grid gap-4">
      <section className="panel p-5">
        <h2 className="text-base font-semibold">Add waiter — name + PIN only</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Your cafe uses <strong>one owner email</strong>. Waiter creates nothing — no email, no
          account. You set their name and PIN, send them the link, they enter the{" "}
          <strong>PIN only</strong>. Link works once and expires in {WAITER_LINK_MINUTES} minutes.
          That device then keeps waiter access to this cafe only, until you revoke it or remove
          the waiter.
        </p>
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const name = String(fd.get("name") ?? "").trim();
            const pin = String(fd.get("pin") ?? "").trim();
            const form = e.currentTarget;
            setBusy(true);
            void (async () => {
              try {
                const created = await createWaiter({ data: { restaurant_id: data.restaurant.id, name, pin } });
                setLastLink({ restaurantId: data.restaurant.id, name, link: `${window.location.origin}/join?token=${created.token}` });
                toast.success(`Waiter ${name} added — send the link + PIN now, link expires in ${WAITER_LINK_MINUTES} minutes`);
                form.reset(); await refresh();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not add waiter");
              } finally { setBusy(false); }
            })();
          }}
        >
          <label className="text-xs">Waiter name
            <input name="name" required maxLength={100} placeholder="Ahmed"
              className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm" />
          </label>
          <label className="text-xs">PIN (4-8 numbers)
            <input name="pin" required inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8} placeholder="1234"
              className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm" />
          </label>
          <Button disabled={busy}>Add waiter + create link</Button>
        </form>
        {lastLink && lastLink.restaurantId === data.restaurant.id && (
          <div className="mt-4 grid gap-2 rounded-lg border border-border p-3">
            <p className="text-sm">Send this link to <strong>{lastLink.name}</strong> with their PIN. Shown once.</p>
            <input readOnly value={lastLink.link} aria-label="New waiter link"
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-md border border-border bg-background p-2 text-sm" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void navigator.clipboard.writeText(lastLink.link)
                .then(() => toast.success("Link copied")).catch(() => toast.error("Copy failed — select the link and copy it"))}>
                Copy link
              </Button>
              <Button size="sm" variant="outline" onClick={() => {
                const text = `Join ${data.restaurant.name} on StampFlow as waiter. Open link, enter your PIN only. Link expires in ${WAITER_LINK_MINUTES} minutes and works once: ${lastLink.link}`;
                if (navigator.share) void navigator.share({ title: "StampFlow waiter", text }).catch(() => {});
                else void navigator.clipboard.writeText(text)
                  .then(() => toast.success("Message copied")).catch(() => toast.error("Copy failed"));
              }}><Share2 /> Share</Button>
              <Button size="sm" variant="ghost" onClick={() => setLastLink(null)}>Hide</Button>
            </div>
          </div>
        )}
      </section>

      <section className="panel p-5">
        <h2 className="text-sm font-semibold">Waiters</h2>
        {!data.staff.length && <p className="mt-2 text-sm text-muted-foreground">No waiters yet.</p>}
        <div className="mt-3 grid gap-2">
          {data.staff.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
              <span>{s.display_name || s.email || "Waiter"}{" "}
                <small className="text-muted-foreground">
                  {s.display_name ? "· PIN waiter" : s.user_id ? "· active" : "· old email waiter"}
                </small>
              </span>
              <span className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                  const pin = window.prompt(`New PIN for ${s.display_name || "waiter"} (4-8 numbers), or leave empty to keep old PIN`) ?? "";
                  if (pin && !/^[0-9]{4,8}$/.test(pin)) { toast.error("PIN must be 4-8 numbers"); return; }
                  setBusy(true);
                  void (async () => {
                    try {
                      const created = await reissue({ data: { staff_id: s.id, ...(pin ? { pin } : {}) } });
                      setLastLink({ restaurantId: data.restaurant.id, name: s.display_name || "Waiter", link: `${window.location.origin}/join?token=${created.token}` });
                      toast.success(`New link created — expires in ${WAITER_LINK_MINUTES} minutes`);
                      await refresh();
                    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not create link"); }
                    finally { setBusy(false); }
                  })();
                }}><Link2 /> New device link</Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                  if (window.confirm(`Remove waiter ${s.display_name || s.email}? All their devices lose access now.`))
                    void run(() => remove({ data: { id: s.id } }), "Waiter removed");
                }}>Remove</Button>
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel p-5">
        <h2 className="text-sm font-semibold">Waiter devices & links</h2>
        {!devices.length && <p className="mt-2 text-sm text-muted-foreground">No devices yet.</p>}
        <div className="mt-3 grid gap-2">
          {devices.map((d) => {
            const dead = !!d.revoked_at || !!d.used_at || Date.parse(d.expires_at) <= Date.now();
            return (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
                <span>{staffName.get(d.staff_id) ?? "Waiter"} · {d.kind === "device" ? "device" : "link"}{" "}
                  <small className="text-muted-foreground">
                    · {d.revoked_at ? "revoked" : d.used_at ? "used" : Date.parse(d.expires_at) <= Date.now() ? "expired" : "active"}
                    {" "}· created {new Date(d.created_at).toLocaleString()}
                    {d.last_seen_at ? ` · last seen ${new Date(d.last_seen_at).toLocaleString()}` : ""}
                  </small>
                </span>
                {!dead && (
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                    if (window.confirm(d.kind === "device" ? "Revoke this device? Waiter loses access on it now." : "Revoke this link?"))
                      void run(() => revokeDevice({ data: { id: d.id } }), "Revoked");
                  }}>Revoke</Button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div></fieldset>
  );
}
