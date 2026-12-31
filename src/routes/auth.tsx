import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/platform/brand";
import { useSession } from "@/components/platform/session";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { PasswordInput } from "@/components/platform/password-input";
import { Turnstile } from "@/components/platform/turnstile";
import { RESEND_SENT_MESSAGE, RESET_SENT_MESSAGE, SIGNUP_SENT_MESSAGE, captchaSiteKey, isDisposableEmail, revealsAccount, visibleSendError } from "@/lib/auth-security";
import { notifyNewSignup } from "@/lib/telegram.functions";
import { PENDING_CONFIRM_EMAIL_KEY, RESEND_COOLDOWN_SECONDS, confirmErrorMessage, loginErrorMessage, safeNextPath } from "@/lib/auth-flow";

export const Route = createFileRoute("/auth")({
  head: () => pageHead("Sign in","Sign in to StampFlow with email or Google.",{path:'/auth',noindex:true}),
  validateSearch: z.object({
    next: z.string().refine((v) => v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")).catch("/").default("/"),
    mode: z.enum(["login", "signup", "forgot"]).catch("login").default("login"),
  }),
  component: Auth,
});

type Mode = "login" | "signup" | "forgot";

function Auth() {
  const { next, mode: initialMode } = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useSession();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [resetCooldown, setResetCooldown] = useState(0);
  const [captcha, setCaptcha] = useState("");
  const [captchaRound, setCaptchaRound] = useState(0);
  const captchaPending = !!captchaSiteKey() && !captcha;
  const spendCaptcha = () => { setCaptcha(""); setCaptchaRound((n) => n + 1); };
  const customerFlow = next.startsWith("/restaurant/");
  const confirmUrl = () =>
    window.location.origin + "/auth/confirm?next=" + encodeURIComponent(next);

  useEffect(() => { document.title = "Sign in | StampFlow"; }, []);
  useEffect(() => {
    if (customerFlow) {
      localStorage.setItem("one-scan-auth-intent", "customer");
      localStorage.setItem("one-scan-last-restaurant", next);
    } else if (next === "/" || next.startsWith("/manage")) {
      localStorage.setItem("one-scan-auth-intent", "owner");
    }
  }, [customerFlow, next]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  useEffect(() => {
    if (resetCooldown <= 0) return;
    const t = setTimeout(() => setResetCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resetCooldown]);

  const goNext = useCallback(() => {
    const saved = sessionStorage.getItem("auth-next");
    sessionStorage.removeItem("auth-next");
    void navigate({ to: safeNextPath(saved, next) });
  }, [navigate, next]);

  // PKCE return (Google): exchange ?code= for a session here, once.
  // detectSessionInUrl is off so this never races the confirm page.
  const codeHandled = useRef(false);
  useEffect(() => {
    if (codeHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error_description") || params.get("error");
    const code = params.get("code");
    if (err) { codeHandled.current = true; setError(confirmErrorMessage(err)); return; }
    if (!code) return;
    codeHandled.current = true;
    setBusy(true);
    void supabase.auth.exchangeCodeForSession(code).then(({ error: e }) => {
      setBusy(false);
      window.history.replaceState(null, "", window.location.pathname);
      if (e) setError(confirmErrorMessage(e.message));
    });
  }, []);

  const handledUser = useRef<string | null>(null);
  useEffect(() => {
    if (!user || handledUser.current === user.id) return;
    handledUser.current = user.id;
    // Telegram "new signup" alert: only on return from a Google OAuth
    // round-trip started on this page. Refresh/session restore/normal
    // login has no flag and never alerts; server dedupes per user ID.
    const freshOAuth = sessionStorage.getItem("auth-oauth-started") === "1";
    sessionStorage.removeItem("auth-oauth-started");
    if (!freshOAuth) { goNext(); return; }
    void notifyNewSignup().catch(() => null).finally(goNext);
  }, [user, goNext]);

  async function google() {
    setError(""); setBusy(true);
    sessionStorage.setItem("auth-next", next);
    sessionStorage.setItem("auth-oauth-started", "1");
    const result = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin + "/auth" },
    });
    if (result.error) {
      sessionStorage.removeItem("auth-next");
      sessionStorage.removeItem("auth-oauth-started");
      setError(result.error.message);
      setBusy(false);
    }
  }

  async function resend(email: string) {
    if (!email || cooldown > 0) return;
    setBusy(true); setError(""); setMessage("");
    const { error: e } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: confirmUrl(), ...(captcha ? { captchaToken: captcha } : {}) },
    });
    setBusy(false);
    spendCaptcha();
    const shown = e && visibleSendError(e);
    if (shown) { setError(shown); return; }
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setMessage(RESEND_SENT_MESSAGE);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const email = String(fd.get("email") ?? "").trim().toLowerCase();
    const password = String(fd.get("password") ?? "");
    const name = String(fd.get("name") ?? "").trim();
    setError(""); setMessage(""); setBusy(true);
    const captchaToken = captcha || undefined;
    try {
      if (mode === "forgot") {
        const { error: e } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + "/reset-password",
          ...(captchaToken ? { captchaToken } : {}),
        });
        const shown = e && visibleSendError(e);
        if (shown) throw new Error(shown);
        setResetCooldown(RESEND_COOLDOWN_SECONDS);
        setMessage(RESET_SENT_MESSAGE);
      } else if (mode === "signup") {
        if (isDisposableEmail(email)) throw new Error("Please use a permanent email address. Temporary inboxes are not allowed.");
        const { data, error: e } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: confirmUrl(), data: { full_name: name }, ...(captchaToken ? { captchaToken } : {}) },
        });
        // New and already-registered addresses must look identical.
        if (e && !revealsAccount(e)) throw new Error(visibleSendError(e) ?? e.message);
        if (data?.session) {
          goNext(); // confirmation already satisfied
        } else {
          setPendingEmail(email);
          localStorage.setItem(PENDING_CONFIRM_EMAIL_KEY, email);
          setCooldown(RESEND_COOLDOWN_SECONDS);
          setMessage(SIGNUP_SENT_MESSAGE);
        }
      } else {
        const { error: e } = await supabase.auth.signInWithPassword({ email, password, options: { ...(captchaToken ? { captchaToken } : {}) } });
        if (e) {
          if ((e.message ?? "").toLowerCase().includes("not confirmed")) { setPendingEmail(email); localStorage.setItem(PENDING_CONFIRM_EMAIL_KEY, email); }
          throw new Error(loginErrorMessage(e.message));
        }
        goNext();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally { setBusy(false); spendCaptcha(); }
  }

  const switchMode = (m: Mode) => { setMode(m); setError(""); setMessage(""); };

  return (
    <div className="auth-page stampflow-gate"><Brand />
      <div className="auth-card stampflow-gate-card">
        <Button variant="ghost" size="sm" className="mb-3 -ml-2" onClick={() => { if (window.history.length > 1) window.history.back(); else void navigate({ to: next.startsWith("/restaurant/") ? next : "/" }); }}>
          <ArrowLeft aria-hidden="true" /> Back
        </Button>
        <h1>{mode === "signup" ? "Create your account" : mode === "forgot" ? "Reset your password" : "Welcome to StampFlow"}</h1>
        <p>{mode === "signup" ? "Use email or Google. We will email a confirmation link." : "Sign in with email or Google."}</p>
        <form className="form-grid" onSubmit={submit}>
          {mode === "signup" && (
            <label>Full name<input name="name" autoComplete="name" required maxLength={100} /></label>
          )}
          <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={255} inputMode="email" /></label>
          {mode !== "forgot" && (
            <PasswordInput key={mode} label="Password" suggest={mode === "signup"} name="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : 1} maxLength={128} />
          )}
          {error && <p className="error-text rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" role="alert">{error}</p>}
          {message && <p className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success" role="status">{message}</p>}
          <Turnstile key={captchaRound} onToken={setCaptcha} />
          <Button disabled={busy || captchaPending || (mode === "forgot" && resetCooldown > 0)} type="submit">
            {busy ? "Please wait…" : mode === "forgot" && resetCooldown > 0 ? "Send again in " + resetCooldown + "s" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}
          </Button>
        </form>
        {pendingEmail && mode !== "forgot" && (
          <Button variant="outline" className="mt-3 w-full" disabled={busy || captchaPending || cooldown > 0} onClick={() => void resend(pendingEmail)}>
            {cooldown > 0 ? "Resend confirmation email in " + cooldown + "s" : "Resend confirmation email"}
          </Button>
        )}
        {mode === "forgot" ? (
          <Button variant="link" size="sm" className="mt-2 px-0" onClick={() => switchMode("login")}>Back to sign in</Button>
        ) : (<>
          <Button variant="link" size="sm" className="forgot-password mt-2 px-0" onClick={() => switchMode("forgot")}>Forgot password?</Button>
          <div className="auth-divider">or continue with</div>
          <div className="social-buttons">
            <Button variant="outline" className="google-button" disabled={busy} onClick={() => void google()}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
              Continue with Google
            </Button>
          </div>
        </>)}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          {mode === "signup" ? "Already have an account?" : "New to StampFlow?"}{" "}
          <Button variant="link" size="sm" className="px-1" onClick={() => switchMode(mode === "signup" ? "login" : "signup")}>
            {mode === "signup" ? "Sign in" : "Create account"}
          </Button>
        </p>
      </div>
    </div>
  );
}
