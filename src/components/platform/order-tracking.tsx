import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Clock3, CookingPot, Hourglass, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getOrderStatus } from "@/lib/platform.functions";
import { money } from "@/lib/loyalty";
import { countdownSeconds, formatCountdown, orderTrackingState } from "@/lib/staff";
import {
  clearTrackedOrder,
  ORDER_PLACED_EVENT,
  readTrackedOrder,
  type TrackedOrder,
} from "@/lib/order-tracking";

export function OrderTracking({ restaurantId }: { restaurantId: string }) {
  const fetchStatus = useServerFn(getOrderStatus);
  const [tracked, setTracked] = useState<TrackedOrder | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setTracked(readTrackedOrder(restaurantId));
    const onPlaced = () => setTracked(readTrackedOrder(restaurantId));
    window.addEventListener(ORDER_PLACED_EVENT, onPlaced);
    return () => window.removeEventListener(ORDER_PLACED_EVENT, onPlaced);
  }, [restaurantId]);

  const status = useQuery({
    queryKey: ["order-status", tracked?.id],
    queryFn: () => fetchStatus({ data: { order_id: tracked!.id } }),
    enabled: !!tracked,
    refetchInterval: (query) => {
      if (query.state.status === "success" && !query.state.data) return false;
      const s = query.state.data?.status;
      return s === "Completed" || s === "Cancelled" ? false : 6000;
    },
    retry: 1,
  });

  const data = status.data;
  const notFound = status.isSuccess && !data;
  const state = data ? orderTrackingState(data.status) : "waiting";
  const remaining = countdownSeconds(data?.ready_at, now);

  useEffect(() => {
    if (state !== "preparing") return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [state]);

  if (!tracked) return null;

  const dismiss = () => {
    clearTrackedOrder(restaurantId);
    setTracked(null);
  };

  return (
    <section id="order-tracking" className="order-tracking" role="status" aria-live="polite">
      <div className="order-tracking-icon" aria-hidden="true">
        {state === "ready" || state === "completed" ? (
          <CheckCircle2 />
        ) : state === "preparing" ? (
          <CookingPot />
        ) : (
          <Hourglass />
        )}
      </div>
      <div className="order-tracking-body">
        <strong>
          Order #{data?.number ?? tracked.number}
          {data?.table_number ? ` · ${data.table_number}` : ""}
        </strong>
        {notFound ? (
          <p>We could not find this order. Please ask the waiter.</p>
        ) : status.isError ? (
          <p>We could not refresh your order status. It is still with the restaurant.</p>
        ) : state === "waiting" ? (
          <p>Waiting for the waiter to accept your order…</p>
        ) : state === "preparing" ? (
          <>
            <p>
              Accepted{data?.prep_minutes ? ` · ready in about ${data.prep_minutes} min` : ""}. Your
              food is being prepared.
            </p>
            {remaining !== null && remaining > 0 ? (
              <p className="order-countdown" aria-hidden="true">
                <Clock3 aria-hidden="true" /> {formatCountdown(remaining)}
              </p>
            ) : (
              <p className="order-countdown">Almost ready…</p>
            )}
          </>
        ) : state === "ready" ? (
          <p>Ready! The waiter is bringing your order.</p>
        ) : state === "completed" ? (
          <p>Completed. Enjoy your meal!</p>
        ) : state === "cancelled" ? (
          <><p>This order was cancelled.</p>{data?.cancel_reason&&<p className="order-cancel-reason">Reason: {data.cancel_reason}</p>}<p>Please ask the waiter.</p></>
        ) : (
          <p>Status: {data?.status}</p>
        )}
        {data && (
          <small>
            {data.restaurant_name} · {money(Number(data.total), data.currency)}
          </small>
        )}
      </div>
      {(state === "completed" || state === "cancelled" || notFound || status.isError) && (
        <Button variant="ghost" size="icon" aria-label="Dismiss order tracking" onClick={dismiss}>
          <X />
        </Button>
      )}
    </section>
  );
}
