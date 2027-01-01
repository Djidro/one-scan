import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ChevronRight, Info, MessageSquare, Printer, ReceiptText, Search, Share2, Undo2, Wallet } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/loyalty";
import {
  receiptItems,
  receiptText,
  refundedForOrder,
  remainingRefundable,
  searchReceipts,
  shiftReport,
  validateRefund,
} from "@/lib/receipts";
import { refundOrder } from "@/lib/operations.functions";
import { waiterRefundOrder } from "@/lib/waiter.functions";
import { useSession, useWorkspace } from "./session";
import { BackButton, useBackClose } from "./back";
import { demoWorkspace } from "@/lib/demo-data";

function useBatch2Data() {
  const workspace = useWorkspace();
  const { user, waiterDevice, demoMode } = useSession();
  const qc = useQueryClient();
  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["workspace"] });
  }
  const demo = demoMode && !user && !waiterDevice && !workspace.data;
  return { user, waiterDevice, data: demo ? demoWorkspace : workspace.data, refresh, demo };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function ReceiptsSection() {
  const { data, refresh, user, waiterDevice, demo } = useBatch2Data();
  const refundFn = useServerFn(refundOrder);
  const deviceRefund = useServerFn(waiterRefundOrder);
  const refund = (args: { data: { order_id: string; amount: number; reason: string; payment_method: "cash" | "card" } }) =>
    waiterDevice && !user ? deviceRefund({ data: { device_token: waiterDevice.token, ...args.data } }) : refundFn(args);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [busy, setBusy] = useState(false);
  const refundingRef = useRef(false);
  const detailRef = useRef<HTMLElement | null>(null);
  const cafeId = data?.restaurant.id;
  useEffect(() => {
    // A receipt selected in one cafe must not stay open in another.
    setSelectedId("");
    setSearch("");
  }, [cafeId]);
  useEffect(() => {
    // Detail sits below the list: bring the tapped receipt into view so the
    // click is visibly answered instead of changing content off-screen.
    if (selectedId) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedId]);
  const orders = useMemo(() => data?.orders ?? [], [data?.orders]);
  const refunds = useMemo(() => data?.refunds ?? [], [data?.refunds]);
  const receipts = useMemo(() => searchReceipts(orders, search), [orders, search]);
  const selected =
    receipts.find((o) => o.id === selectedId) ?? orders.find((o) => o.id === selectedId);
  const currency = data?.restaurant.currency ?? "OMR";
  const fmt = (n: number) => money(n, currency);

  useBackClose(!!selected, () => setSelectedId(""));

  if (!data) return <p className="loading-state">Sign in to see receipts.</p>;

  const selectedRefunds = selected ? refunds.filter((r) => r.order_id === selected.id) : [];
  const remaining = selected ? remainingRefundable(selected, refunds) : 0;

  function printReceipt() {
    if (!selected || !data) return;
    const text = receiptText({
      cafeName: data.restaurant.name,
      order: selected,
      refunds,
      formatMoney: fmt,
    });
    const win = window.open("", "_blank", "width=420,height=640");
    if (!win) {
      toast.error("Allow pop-ups to print the receipt");
      return;
    }
    win.document.write(
      `<!doctype html><title>Receipt #${selected.number}</title>` +
        `<pre style="font:14px/1.6 monospace;white-space:pre-wrap;padding:16px">${escapeHtml(text)}</pre>`,
    );
    win.document.close();
    win.focus();
    win.print();
  }

  async function shareReceipt() {
    if (!selected || !data) return;
    const text = receiptText({
      cafeName: data.restaurant.name,
      order: selected,
      refunds,
      formatMoney: fmt,
    });
    try {
      if (navigator.share) {
        await navigator.share({ title: `Receipt #${selected.number}`, text });
      } else {
        await navigator.clipboard.writeText(text);
        toast.success("Receipt copied — paste it anywhere to share");
      }
    } catch {
      // User cancelled the share sheet; nothing to do.
    }
  }

  async function submitRefund(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (demo || !selected || refundingRef.current) return;
    const fd = new FormData(e.currentTarget);
    const amount = Number(fd.get("amount"));
    const reason = String(fd.get("reason") ?? "");
    const payment = String(fd.get("payment_method") ?? "cash");
    const problem = validateRefund({ amount, remaining, reason, paymentMethod: payment });
    if (problem) {
      toast.error(problem);
      return;
    }
    if (
      !window.confirm(
        `Refund ${fmt(amount)} (${payment}) for receipt #${selected.number}? The owner will see this refund and your reason.`,
      )
    )
      return;
    refundingRef.current = true;
    setBusy(true);
    try {
      await refund({
        data: {
          order_id: selected.id,
          amount,
          reason: reason.trim(),
          payment_method: payment as "cash" | "card",
        },
      });
      toast.success(`Refunded ${fmt(amount)} for receipt #${selected.number}`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Refund failed");
    } finally {
      refundingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 receipts-page">
      <section className="panel receipts-panel">
        <label className="pos-search receipts-search">
          <Search aria-hidden="true" />
          <input
            aria-label="Search receipts"
            placeholder="Search receipt number, customer, table or item…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <p className="mt-2 text-xs text-muted-foreground">
          {receipts.length} completed sale{receipts.length === 1 ? "" : "s"}
          {search.trim() ? " matching your search" : ""}. Tap a receipt to view, reprint, share or
          refund.
          {orders.length >= 1000
            ? " Showing the latest 1,000 orders loaded; older receipts are kept in the database but not loaded here yet."
            : ""}
        </p>
        {!receipts.length && (
          <p className="mt-3 text-sm text-muted-foreground">No completed sales found.</p>
        )}
        <div className="mt-3 grid gap-2">
          {receipts.slice(0, 100).map((o) => {
            const refunded = refundedForOrder(refunds, o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => setSelectedId(o.id)}
                aria-expanded={o.id === selectedId}
                aria-label={`View receipt ${o.number}`}
                className={`receipt-row${o.id === selectedId ? " selected" : ""}`}
              >
                <span className="receipt-row-icon"><ReceiptText aria-hidden="true" /></span>
                <span className="receipt-row-main">
                  <strong>#{o.number}</strong> · {o.table_number}
                  {o.customer_name ? ` · ${o.customer_name}` : ""}{" "}
                  <small className="text-muted-foreground">
                    {new Date(o.completed_at ?? o.created_at).toLocaleString()}
                    {o.payment_method ? ` · ${o.payment_method}` : ""}
                    {refunded > 0 ? ` · refunded ${fmt(refunded)}` : ""}
                  </small>
                </span>
                <span className="receipt-amount">{fmt(Number(o.total))}</span><ChevronRight aria-hidden="true" className="receipt-chevron" />
              </button>
            );
          })}
        </div>
        {receipts.length > 100 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Showing first 100 — search to find older receipts.
          </p>
        )}
      </section>

      {selected && (
        <section ref={detailRef} className="panel receipts-panel receipts-detail" aria-label={`Receipt ${selected.number}`}>
          <BackButton label="Back to receipts" onClick={() => { setSelectedId(""); window.scrollTo?.({ top: 0 }); }} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="receipt-detail-title">
              <span className="receipt-row-icon"><ReceiptText aria-hidden="true" /></span>
              Receipt #{selected.number} · {data.restaurant.name}
            </h2>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="receipt-action-btn" onClick={printReceipt}>
                <Printer /> Print / reprint
              </Button>
              <Button variant="outline" size="sm" className="receipt-action-btn" onClick={() => void shareReceipt()}>
                <Share2 /> Share
              </Button>
            </div>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {new Date(selected.completed_at ?? selected.created_at).toLocaleString()} · Table{" "}
            {selected.table_number}
            {selected.customer_name ? ` · ${selected.customer_name}` : ""}
            {selected.payment_method ? ` · paid ${selected.payment_method}` : ""}
          </p>
          <div className="receipt-items">
            {receiptItems(selected.items).map((item, i) => (
              <p key={i} className="flex justify-between gap-2">
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span>{fmt(item.price * item.quantity)}</span>
              </p>
            ))}
            {Number(selected.discount ?? 0) > 0 && (
              <p className="flex justify-between gap-2">
                <span>Discount</span>
                <span>-{fmt(Number(selected.discount))}</span>
              </p>
            )}
            <p className="receipt-total">
              <span>Total</span>
              <span>{fmt(Number(selected.total))}</span>
            </p>
            {selectedRefunds.length > 0 && (
              <>
                <p className="flex justify-between gap-2">
                  <span>Refunded</span>
                  <span>-{fmt(refundedForOrder(refunds, selected.id))}</span>
                </p>
                <p className="flex justify-between gap-2 font-semibold">
                  <span>Remaining refundable</span>
                  <span>{fmt(remaining)}</span>
                </p>
              </>
            )}
          </div>

          {selectedRefunds.length > 0 && (
            <div className="mt-4 grid gap-2">
              <h3 className="text-sm font-semibold">Refunds on this receipt</h3>
              {selectedRefunds.map((r) => (
                <p key={r.id} className="rounded-lg border border-border p-3 text-sm">
                  <strong>
                    {fmt(Number(r.amount))} · {r.payment_method}
                  </strong>{" "}
                  <small className="text-muted-foreground">
                    {new Date(r.created_at ?? "").toLocaleString()}
                  </small>
                  <br />
                  Reason: {r.reason}
                </p>
              ))}
            </div>
          )}

          {remaining > 0 ? (
            <form
              key={`${selected.id}-${remaining}`}
              className="receipt-refund-form"
              onSubmit={(e) => void submitRefund(e)}
            >
              <label className="text-xs">
                <span className="receipt-field-label"><Wallet aria-hidden="true" /> Refund amount (max {fmt(remaining)})</span>
                <input
                  name="amount"
                  type="number"
                  step="0.001"
                  min="0.001"
                  max={remaining}
                  defaultValue={remaining}
                  required
                  className="receipt-input"
                />
              </label>
              <label className="text-xs">
                <span className="receipt-field-label"><Undo2 aria-hidden="true" /> Refund by</span>
                <select
                  name="payment_method"
                  defaultValue={selected.payment_method === "card" ? "card" : "cash"}
                  className="receipt-input"
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                </select>
              </label>
              <label className="text-xs">
                <span className="receipt-field-label"><MessageSquare aria-hidden="true" /> Reason (required, owner sees it)</span>
                <input
                  name="reason"
                  required
                  minLength={3}
                  maxLength={500}
                  placeholder="e.g. Wrong drink made"
                  className="receipt-input"
                />
              </label>
              <Button className="receipt-refund-btn" disabled={demo || busy}>
                <Undo2 /> {demo ? "Refund (sample only)" : busy ? "Refunding…" : "Refund"}
              </Button>
              <p className="receipt-info-note"><Info aria-hidden="true" />
                Cash refunds come out of your open shift drawer and reduce expected cash at close.
                No owner approval needed.
              </p>
            </form>
          ) : (
            <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
              This receipt is fully refunded.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export function ReportsSection() {
  const { data, user, demo } = useBatch2Data();
  if (!data) return <p className="loading-state">Sign in to see reports.</p>;
  const currency = data.restaurant.currency;
  const fmt = (n: number) => money(n, currency);
  const owner = data.role === "owner";
  // Waiter workspace already contains only their own shifts; keep the
  // refund list to their own refunds too. Owner sees everything.
  const visibleRefunds = owner
    ? data.refunds
    : data.refunds.filter(
        (r) => r.created_by === user?.id || data.shifts.some((s) => s.id === r.shift_id),
      );
  const closed = data.shifts.filter((s) => s.status === "closed");
  const orderNumber = new Map(data.orders.map((o) => [o.id, o.number]));
  const unlinkedRefunds = visibleRefunds.filter((r) => !r.shift_id);

  return (
    <div className="reports-page">
      <section className="panel reports-panel">
        <h2 className="reports-title">
          {owner ? "Closed shifts — all staff" : "Your closed shifts"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Sales, cash/card, refunds, expected vs counted cash for every closed shift.
        </p>
        {!closed.length && (
          <p className="mt-3 text-sm text-muted-foreground">No closed shifts yet.</p>
        )}
        <div className="mt-3 grid gap-3">
          {closed.map((shift) => {
            const report = shiftReport(shift, data.orders, visibleRefunds);
            return (
              <article key={shift.id} className="report-shift">
                <div className="flex flex-wrap justify-between gap-2 text-sm">
                  <strong>
                    {new Date(shift.opened_at).toLocaleString()} →{" "}
                    {shift.closed_at ? new Date(shift.closed_at).toLocaleString() : ""}
                    {owner && !demo && shift.user_id !== user?.id ? " · staff" : ""}
                  </strong>
                  <span
                    className={`report-variance ${report.variance === 0 ? "ok" : "bad"}`}
                  >
                    Variance{" "}
                    {report.variance == null
                      ? "—"
                      : `${report.variance > 0 ? "+" : ""}${fmt(report.variance)}`}
                  </span>
                </div>
                <div className="report-stats">
                  <Stat label="Orders" value={String(report.orderCount)} />
                  <Stat label="Total sales" value={fmt(report.totalSales)} />
                  <Stat label="Cash sales" value={fmt(report.cashSales)} />
                  <Stat label="Card sales" value={fmt(report.cardSales)} />
                  <Stat label="Refunds" value={fmt(report.totalRefunds)} sub={`Cash ${fmt(report.cashRefunds)} · Card ${fmt(report.cardRefunds)}`} />
                  <Stat label="Expected cash" value={fmt(report.expectedCash)} />
                  <Stat
                    label="Counted cash"
                    value={report.countedCash == null ? "—" : fmt(report.countedCash)}
                  />
                  <Stat label="Opening cash" value={fmt(Number(shift.opening_cash))} />
                </div>
                {report.loadedOrderCount < report.orderCount && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Older orders from this shift are beyond the loaded window, so sales totals
                    above are partial. Expected vs counted cash is still exact.
                  </p>
                )}
                {shift.notes && (
                  <p className="mt-2 text-sm text-muted-foreground">Notes: {shift.notes}</p>
                )}
                {report.refunds.length > 0 && (
                  <div className="mt-3 grid gap-2">
                    <h3 className="text-xs font-semibold">Refund reasons</h3>
                    {report.refunds.map((r) => (
                      <p key={r.id} className="rounded-lg border border-border p-3 text-sm">
                        <strong>
                          {fmt(Number(r.amount))} · {r.payment_method}
                          {orderNumber.has(r.order_id)
                            ? ` · receipt #${orderNumber.get(r.order_id)}`
                            : ""}
                        </strong>{" "}
                        <small className="text-muted-foreground">
                          {new Date(r.created_at ?? "").toLocaleString()}
                        </small>
                        <br />
                        Reason: {r.reason}
                      </p>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {unlinkedRefunds.length > 0 && (
        <section className="panel reports-panel">
          <h2 className="reports-title">Refunds not linked to a shift</h2>
          <div className="mt-3 grid gap-2">
            {unlinkedRefunds.map((r) => (
              <p key={r.id} className="rounded-lg border border-border p-3 text-sm">
                <strong>
                  {fmt(Number(r.amount))} · {r.payment_method}
                  {orderNumber.has(r.order_id) ? ` · receipt #${orderNumber.get(r.order_id)}` : ""}
                </strong>{" "}
                <small className="text-muted-foreground">
                  {new Date(r.created_at ?? "").toLocaleString()}
                </small>
                <br />
                Reason: {r.reason}
              </p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="report-stat">
      <small>{label}</small>
      <strong>{value}</strong>
      {sub && <span>{sub}</span>}
    </div>
  );
}
