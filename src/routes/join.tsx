import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/shell";
import { useSession } from "@/components/platform/session";
import { redeemInviteLink } from "@/lib/operations.functions";
import { pageHead } from "@/lib/loyalty";

export const Route = createFileRoute("/join")({
  head: () => pageHead("Join cafe", "Join a cafe on StampFlow as a waiter with an invite link."),
  validateSearch: z.object({
    token: z.string().max(200).catch("").default(""),
  }),
  component: Join,
});

function Join() {
  const { token } = Route.useSearch();
  const { user, ready, selectRestaurant } = useSession();
  const redeem = useServerFn(redeemInviteLink);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [joined, setJoined] = useState("");
  const joiningRef = useRef(false);

  const next = `/join?token=${encodeURIComponent(token)}`;
  const validToken = /^[A-Za-z0-9_-]{32,128}$/.test(token);

  async function join() {
    if (joiningRef.current) return;
    joiningRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await redeem({ data: { token } });
      setJoined(result.restaurant_name);
      // Cafe isolation: select only the cafe this link joined.
      selectRestaurant(result.restaurant_id);
      await qc.invalidateQueries({ queryKey: ["workspace"] });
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
          <p>This invite link is not valid. Ask the cafe owner to send you a new invite link.</p>
        ) : joined ? (
          <p>Welcome to {joined}. Opening your waiter workspace…</p>
        ) : !ready ? (
          <p>Checking your sign-in…</p>
        ) : !user ? (
          <>
            <p>
              Sign in or create an account first. After that you will come back here and join this
              cafe only.
            </p>
            <Button asChild className="mt-5 w-full">
              <Link to="/auth" search={{ mode: "signup", next }}>
                Create account
              </Link>
            </Button>
            <Button asChild variant="outline" className="mt-3 w-full">
              <Link to="/auth" search={{ mode: "login", next }}>
                Sign in
              </Link>
            </Button>
          </>
        ) : (
          <>
            <p>
              You are signed in as {user.email}. Tap below to join this cafe as a waiter. You will
              only see this cafe in your workspace.
            </p>
            {error && (
              <p className="error-text mt-3" role="alert">
                {error}
              </p>
            )}
            <Button className="mt-5 w-full" disabled={busy} onClick={() => void join()}>
              {busy ? "Joining…" : "Join this cafe"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
