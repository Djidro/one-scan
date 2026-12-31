import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { notifyNewSignup } from "@/lib/telegram.functions";
import { Turnstile } from "@/components/platform/turnstile";
import { RESEND_SENT_MESSAGE, captchaSiteKey, visibleSendError } from "@/lib/auth-security";
import {
  PENDING_CONFIRM_EMAIL_KEY,
  RESEND_COOLDOWN_SECONDS,
  confirmErrorMessage,
  parseConfirmParams,
} from "@/lib/auth-flow";

export const Route = createFileRoute("/auth_/confirm")({
  head: () => pageHead("Confirm email","Confirm your StampFlow email address.",{path:'/auth/confirm',noindex:true}),
  component: Confirm,
});

function Confirm() {
  const navigate = useNavigate();
  const [state, setState] = useState<"working" | "success" | "error">("working");
  const [message, setMessage] = useState("Confirming your email…");
  const [next, setNext] = useState("/");
  const [email, setEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [captchaRound, setCaptchaRound] = useState(0);
  const captchaPending = !!captchaSiteKey() && !captcha;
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
      const p = parseConfirmParams(window.location.search, window.location.hash);
      setNext(p.next);
      // Prefill resend from signup on this device; only shown on error.
      setEmail(localStorage.getItem(PENDING_CONFIRM_EMAIL_KEY) ?? "");
      const succeed = (already: boolean) => {
        localStorage.removeItem(PENDING_CONFIRM_EMAIL_KEY);
        window.history.replaceState(null, "", window.location.pathname);
        void notifyNewSignup().catch(() => null);
        setState("success");
        setMessage(already ? "Your email is already confirmed. You are signed in." : "Email confirmed. Welcome to StampFlow!");
        setTimeout(() => void navigate({ to: p.next }), 1200);
      };
      const fail = async (raw: string) => {
        // Reused/expired link, but the account is confirmed + signed in.
        const { data } = await supabase.auth.getUser();
        if (data.user?.email_confirmed_at) { succeed(true); return; }
        setState("error");
        setMessage(confirmErrorMessage(raw));
      };
      if (p.error) { await fail(p.error); return; }
      try {
        if (p.tokenHash) {
          // Template link: verifyOtp works on any device/browser.
          let { error } = await supabase.auth.verifyOtp({ type: p.otpType, token_hash: p.tokenHash });
          if (error && p.otpType === "email") {
            // Older templates label signup tokens differently; one retry.
            ({ error } = await supabase.auth.verifyOtp({ type: "signup", token_hash: p.tokenHash }));
          }
          if (error) { await fail(error.message); return; }
          succeed(false); return;
        }
        if (p.accessToken && p.refreshToken) {
          // Default ConfirmationURL implicit redirect: session in hash.
          const { error } = await supabase.auth.setSession({
            access_token: p.accessToken,
            refresh_token: p.refreshToken,
          });
          if (error) { await fail(error.message); return; }
          succeed(false); return;
        }
        if (p.code) {
          // PKCE redirect: needs the verifier from the signup browser.
          const { error } = await supabase.auth.exchangeCodeForSession(p.code);
          if (error) { await fail(error.message); return; }
          succeed(false); return;
        }
        const { data } = await supabase.auth.getUser();
        if (data.user?.email_confirmed_at) { succeed(true); return; }
        setState("error");
        setMessage("This confirmation link is missing its code. Tap Resend below for a new link.");
      } catch {
        setState("error");
        setMessage("Network problem. Check your internet and open the link again.");
      }
    })();
  }, [navigate]);

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cooldown > 0 || busy || !email || captchaPending) return;
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: window.location.origin + "/auth/confirm?next=" + encodeURIComponent(next), ...(captcha ? { captchaToken: captcha } : {}) },
    });
    setBusy(false);
    setCaptcha(""); setCaptchaRound((n) => n + 1);
    const shown = error && visibleSendError(error);
    if (shown) { setMessage(shown); return; }
    localStorage.setItem(PENDING_CONFIRM_EMAIL_KEY, email);
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setMessage(RESEND_SENT_MESSAGE);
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
            <label>Email address<input name="email" type="email" autoComplete="email" required inputMode="email" value={email} onChange={(e) => setEmail(e.target.value.trim().toLowerCase())} /></label>
            <Turnstile key={captchaRound} onToken={setCaptcha} />
            <Button disabled={busy || captchaPending || cooldown > 0} type="submit">
              {cooldown > 0 ? "Resend in " + cooldown + "s" : "Resend confirmation email"}
            </Button>
          </form>
          <Button asChild variant="link" className="mt-3"><Link to="/auth" search={{ next }}>Back to sign in</Link></Button>
        </>)}
      </div>
    </div>
  );
}
