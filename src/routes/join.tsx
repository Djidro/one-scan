import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { useSession } from "@/components/platform/session";
import { redeemWaiterPinLink } from "@/lib/waiter.functions";
import { isValidWaiterPin } from "@/lib/waiter-device";
import { withTimeout } from "@/lib/timeout";
import { pageHead } from "@/lib/loyalty";

export const Route = createFileRoute("/join")({
  head: () => pageHead("Join cafe","Join a cafe on StampFlow as a waiter with your PIN.",{path:'/join',noindex:true}),
  validateSearch: z.object({ token: z.string().default("") }),
  component: Join,
});

function Join() {
  const { token } = Route.useSearch();
  const { waiterDevice, setWaiterDevice } = useSession();
  const redeem = useServerFn(redeemWaiterPinLink);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const joiningRef = useRef(false);
  const validToken = /^[A-Za-z0-9_-]{32,128}$/.test(token);

  async function join(e: FormEvent) {
    e.preventDefault();
    if (joiningRef.current) return;
    if (!isValidWaiterPin(pin)) {
      setError("Enter your PIN (4-8 numbers)");
      return;
    }
    joiningRef.current = true;
    setBusy(true);
    setError("");
    try {
      const device = await withTimeout(
        redeem({ data: { token, pin, device_label: navigator.userAgent.slice(0, 100) } }),
        20000,
        "Joining took too long. Check internet and tap Join again — if it says the link was used, you already joined: open Orders.",
      );
      setWaiterDevice(device);
      // Do not await the refetch: a hung workspace request would leave
      // this screen on "Joining…" even though joining already worked.
      void qc.invalidateQueries({ queryKey: ["workspace"] });
      await navigate({ to: "/manage/$section", params: { section: "orders" } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join with this link");
    } finally {
      joiningRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <Brand />
      <div className="auth-card">
        <h1>Join a cafe as waiter</h1>
        {!validToken ? (
          <p>This link is not valid. Ask the cafe owner to send you a new link.</p>
        ) : waiterDevice ? (
          <>
            <p>
              You already have waiter access to {waiterDevice.restaurantName || "your cafe"} on this
              device.
            </p>
            <Button
              className="mt-5 w-full"
              onClick={() =>
                void navigate({ to: "/manage/$section", params: { section: "orders" } })
              }
            >
              Open waiter workspace
            </Button>
          </>
        ) : (
          <>
            <p>
              No email, no account. Enter the <strong>PIN</strong> the cafe owner gave you. This
              link works <strong>once only</strong> and <strong>expires in 20 minutes</strong>.
              After you join, this device keeps waiter access to this cafe only, until the owner
              removes it.
            </p>
            <form onSubmit={(e) => void join(e)} className="mt-5 grid gap-3">
              <label className="text-sm">
                PIN
                <input
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, "").slice(0, 8))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="••••"
                  aria-label="Waiter PIN"
                  className="mt-1 w-full rounded-md border border-border bg-background p-3 text-center text-2xl tracking-[0.5em]"
                />
              </label>
              {error && (
                <p className="error-text" role="alert">
                  {error}
                </p>
              )}
              <Button className="w-full" disabled={busy || pin.length < 4}>
                {busy ? "Joining…" : "Join this cafe"}
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
