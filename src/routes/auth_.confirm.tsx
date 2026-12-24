import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { notifyNewSignup } from "@/lib/telegram.functions";
import { RESEND_COOLDOWN_SECONDS, confirmErrorMessage, safeNextPath } from "@/lib/auth-flow";

export const Route = createFileRoute("/auth_/confirm")({
  head: () => pageHead("Confirm email","Confirm your StampFlow email address.",{path:'/auth/confirm',noindex:true}),
  component: Confirm,
});

function Confirm() {
  const navigate = useNavigate();
  const [state, setState] = useState<"working" | "success" | "error">("working");
  const [message, setMessage] = useState("Confirming your email…");
  const [next, setNext] = useState("/");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void (async () => {
      const params = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const target = safeNextPath(params.get("next"), "/");
      setNext(target);
      const err = params.get("error_description") || hash.get("error_description") || params.get("error");
      if (err) { setState("error"); setMessage(confirmErrorMessage(err)); return; }
      try {
        const tokenHash = params.get("token_hash");
        const code = params.get("code");
        let error: { message: string } | null = null;
        if (tokenHash) {
          // Email template link: works on any device/browser.
          ({ error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash }));
        } else if (code) {
          // PKCE link: exchange the authorization code for a session.
          ({ error } = await supabase.auth.exchangeCodeForSession(code));
        } else {
          const { data } = await supabase.auth.getUser();
          if (data.user?.email_confirmed_at) {
            setState("success"); setMessage("Your email is already confirmed. You are signed in.");
            return;
          }
          setState("error");
          setMessage("This confirmation link is missing its code. Enter your email below for a new link.");
          return;
        }
        if (error) {
          // Already-confirmed / reused link but a valid session exists.
          const { data } = await supabase.auth.getUser();
          if (data.user?.email_confirmed_at) {
            setState("success"); setMessage("Your email is already confirmed. You are signed in.");
            return;
          }
          setState("error"); setMessage(confirmErrorMessage(error.message)); return;
        }
        window.history.replaceState(null, "", window.location.pathname);
        // Session is set immediately by verifyOtp/exchange; alert once
        // for this new account (server dedupes per user ID).
        void notifyNewSignup().catch(() => null);
        setState("success");
        setMessage("Email confirmed. Welcome to StampFlow!");
        setTimeout(() => void navigate({ to: target }), 1200);
      } catch {
        setState("error");
        setMessage("Network problem. Check your internet and open the link again.");
      }
    })();
  }, [navigate]);

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cooldown > 0 || busy) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim().toLowerCase();
    if (!email) return;
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: window.location.origin + "/auth/confirm?next=" + encodeURIComponent(next) },
    });
    setBusy(false);
    if (error) { setMessage(confirmErrorMessage(error.message)); return; }
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setMessage("New confirmation email sent to " + email + ". Open the link to finish.");
  }

  return (
    <div className="auth-page stampflow-gate"><Brand />
      <div className="auth-card stampflow-gate-card">
        <h1>{state === "success" ? "Email confirmed" : state === "error" ? "Confirmation problem" : "Confirming…"}</h1>
        <p role="status">{message}</p>
        {state === "success" && (
          <Button className="mt-4 w-full" onClick={() => void navigate({ to: next })}>Continue</Button>
        )}
        {state === "error" && (<>
          <form className="form-grid mt-4" onSubmit={resend}>
            <label>Email address<input name="email" type="email" autoComplete="email" required inputMode="email" /></label>
            <Button disabled={busy || cooldown > 0} type="submit">
              {cooldown > 0 ? "Resend in " + cooldown + "s" : "Resend confirmation email"}
            </Button>
          </form>
          <Button asChild variant="link" className="mt-3"><Link to="/auth" search={{ next }}>Back to sign in</Link></Button>
        </>)}
      </div>
    </div>
  );
}
