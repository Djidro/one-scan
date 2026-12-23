import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { useSession } from "@/components/platform/session";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { parseAuthForm } from "@/lib/auth-form";
import {
  CONFIRMATION_POLL_MS,
  CONFIRMATION_RATE_LIMIT_BACKOFF_MS,
  CONFIRMATION_TIMEOUT_MS,
  confirmationAttemptOutcome,
  isExistingAccountSignup,
} from "@/lib/confirmation-poll";

export const Route = createFileRoute("/auth")({
  head: () =>
    pageHead("Sign in", "Securely sign in to your StampFlow restaurant or customer account."),
  validateSearch: z.object({
    mode: z.enum(["login", "signup"]).catch("login").default("login"),
    next: z
      .string()
      .refine((v) => v.startsWith("/") && !v.startsWith("//") && !v.includes("\\"))
      .catch("/")
      .default("/"),
  }),
  component: Auth,
});

function Auth() {
  const search = Route.useSearch();
  const { next } = search;
  const navigate = useNavigate();
  const { user, setDemoMode } = useSession();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">(search.mode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  // Waiting-for-confirmation: password held in memory only (ref, never
  // storage) so this page can sign in automatically once the user taps
  // the confirmation link, e.g. on their phone while this stays on laptop.
  const [pendingEmail, setPendingEmail] = useState("");
  const [existingAccount, setExistingAccount] = useState(false);
  const [resent, setResent] = useState(false);
  const [checking, setChecking] = useState(false);
  const [waitTimedOut, setWaitTimedOut] = useState(false);
  const pendingPasswordRef = useRef("");
  const attemptInFlightRef = useRef(false);
  const customerFlow = next.startsWith("/restaurant/");

  useEffect(() => {
    document.title =
      (mode === "signup" ? "Create account" : mode === "forgot" ? "Reset password" : "Sign in") +
      " | StampFlow";
  }, [mode]);

  useEffect(() => {
    if (customerFlow) {
      localStorage.setItem("one-scan-auth-intent", "customer");
      localStorage.setItem("one-scan-last-restaurant", next);
    } else if (next === "/" || next.startsWith("/manage")) {
      localStorage.setItem("one-scan-auth-intent", "owner");
    }
  }, [customerFlow, next]);

  const goNext = useCallback(() => {
    const saved = sessionStorage.getItem("auth-next");
    sessionStorage.removeItem("auth-next");
    void navigate({
      to: saved?.startsWith("/") && !saved.startsWith("//") && !saved.includes("\\") ? saved : next,
    });
  }, [navigate, next]);

  useEffect(() => {
    if (user) goNext();
  }, [user, goNext]);

  // Same-browser confirmation / Google: continue immediately.
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user) {
        pendingPasswordRef.current = "";
        goNext();
      }
    });
    return () => subscription.unsubscribe();
  }, [goNext]);

  const clearPending = useCallback(() => {
    pendingPasswordRef.current = "";
    setPendingEmail("");
    setExistingAccount(false);
    setResent(false);
    setWaitTimedOut(false);
  }, []);

  const attemptConfirmationSignIn = useCallback(async (): Promise<
    "success" | "wait" | "backoff" | "stop"
  > => {
    if (attemptInFlightRef.current || !pendingEmail || !pendingPasswordRef.current) return "stop";
    attemptInFlightRef.current = true;
    setChecking(true);
    try {
      const r = await supabase.auth.signInWithPassword({
        email: pendingEmail,
        password: pendingPasswordRef.current,
      });
      const outcome = confirmationAttemptOutcome(r.error, !!r.data.session);
      if (outcome === "success") {
        pendingPasswordRef.current = "";
        setMessage("Email confirmed. Opening StampFlow…");
        goNext();
      } else if (outcome === "stop") {
        pendingPasswordRef.current = "";
        setExistingAccount(true);
        setMessage("");
        setError(
          "This email already has an account, and that password did not match it. Sign in with your account password, or use Forgot password.",
        );
      }
      return outcome;
    } catch {
      return "wait";
    } finally {
      attemptInFlightRef.current = false;
      setChecking(false);
    }
  }, [pendingEmail, goNext]);

  // Poll every 5s while waiting (confirmation may be on another device,
  // so no session exists here until we sign in). Back off on rate limit,
  // stop after 10 minutes with a manual continue button.
  useEffect(() => {
    if (!pendingEmail || existingAccount || waitTimedOut) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const tick = async () => {
      if (cancelled) return;
      if (Date.now() - startedAt > CONFIRMATION_TIMEOUT_MS) {
        setWaitTimedOut(true);
        return;
      }
      const outcome = await attemptConfirmationSignIn();
      if (cancelled || outcome === "success" || outcome === "stop") return;
      timer = setTimeout(
        () => void tick(),
        outcome === "backoff" ? CONFIRMATION_RATE_LIMIT_BACKOFF_MS : CONFIRMATION_POLL_MS,
      );
    };
    timer = setTimeout(() => void tick(), CONFIRMATION_POLL_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pendingEmail, existingAccount, waitTimedOut, attemptConfirmationSignIn]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setMessage("");
    const fd = new FormData(e.currentTarget);
    const result = parseAuthForm(mode, {
      email: fd.get("email"),
      password: fd.get("password") ?? "",
      name: fd.get("name") ?? "",
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Check your information");
      return;
    }
    setBusy(true);
    try {
      const { email, password, name } = result.data;
      if (mode === "forgot") {
        const r = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + "/reset-password",
        });
        if (r.error) throw r.error;
        setMessage("Reset link sent to " + email + ". Check your inbox and spam folder.");
      } else if (mode === "signup") {
        const r = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: name },
            emailRedirectTo: window.location.origin + "/auth?next=" + encodeURIComponent(next),
          },
        });
        if (r.error) throw r.error;
        if (!r.data.session) {
          if (isExistingAccountSignup(r.data.user)) {
            clearPending();
            setExistingAccount(true);
            setPendingEmail(email);
            setMessage(
              "This email already has a StampFlow account, so no new account was created. If you just confirmed it on your phone, tap Sign in below with your account password. Forgot it? Use Forgot password.",
            );
          } else {
            pendingPasswordRef.current = password;
            setExistingAccount(false);
            setWaitTimedOut(false);
            setPendingEmail(email);
            setResent(false);
            setMessage("");
          }
        }
      } else {
        const r = await supabase.auth.signInWithPassword({ email, password });
        if (r.error) {
          if (/confirm/i.test(r.error.message) || r.error.code === "email_not_confirmed") {
            pendingPasswordRef.current = password;
            setExistingAccount(false);
            setWaitTimedOut(false);
            setPendingEmail(email);
            setResent(false);
            setMessage("");
          } else throw r.error;
        }
      }
    } catch (err) {
      setError(
        mode === "forgot"
          ? "Could not send reset link: " +
              (err instanceof Error ? err.message : "please try again")
          : err instanceof Error
            ? err.message
            : "Unable to sign in",
      );
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!pendingEmail || resent) return;
    setError("");
    const r = await supabase.auth.resend({
      type: "signup",
      email: pendingEmail,
      options: {
        emailRedirectTo: window.location.origin + "/auth?next=" + encodeURIComponent(next),
      },
    });
    if (r.error) setError(r.error.message);
    else {
      setResent(true);
      setWaitTimedOut(false);
      if (!existingAccount)
        setMessage("Confirmation email sent again to " + pendingEmail + ". Check inbox and spam.");
    }
  }

  async function social(provider: "google") {
    setError("");
    sessionStorage.setItem("auth-next", next);
    const result = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin + "/auth" },
    });
    if (result.error) {
      sessionStorage.removeItem("auth-next");
      setError(result.error.message);
    }
  }

  const waiting = !!pendingEmail && !existingAccount;
  const switchMode = (m: "login" | "signup" | "forgot") => {
    clearPending();
    setMode(m);
    setError("");
    setMessage("");
  };

  return (
    <div className="auth-page stampflow-gate">
      <Brand />
      <div className="auth-card stampflow-gate-card">
        <h1>
          {waiting
            ? "Check your email"
            : mode === "signup"
              ? "Create your account"
              : mode === "forgot"
                ? "Reset your password"
                : "Welcome back"}
        </h1>
        <p>
          {waiting
            ? "We sent a confirmation link to " + pendingEmail + "."
            : mode === "signup"
              ? "Your next connection starts here."
              : "Good food brings people together. Keep them coming back."}
        </p>
        {waiting ? (
          <div className="form-grid">
            <p
              className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success"
              role="status"
              aria-live="polite"
            >
              {waitTimedOut
                ? "Still waiting. Tap the confirmation link in your email (check spam too), then tap “I confirmed — continue”."
                : "Waiting for confirmation… Tap the link in your email — on your phone is fine. This page will continue automatically."}
              {checking && !waitTimedOut ? " Checking…" : ""}
            </p>
            {error && (
              <p
                className="error-text rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
                role="alert"
              >
                {error}
              </p>
            )}
            {message && (
              <p
                className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success"
                role="status"
              >
                {message}
              </p>
            )}
            <Button
              type="button"
              disabled={checking}
              onClick={() => void attemptConfirmationSignIn()}
            >
              {checking ? "Checking…" : "I confirmed — continue"}
            </Button>
            <Button type="button" variant="outline" disabled={resent} onClick={() => void resend()}>
              {resent ? "Confirmation email sent" : "Resend confirmation email"}
            </Button>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="px-1"
              onClick={() => switchMode("login")}
            >
              Use a different email / sign in
            </Button>
          </div>
        ) : (
          <>
            <form className="form-grid" onSubmit={submit}>
              {mode === "signup" && (
                <label>
                  Full name
                  <input name="name" autoComplete="name" required maxLength={100} />
                </label>
              )}
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={255}
                  defaultValue={pendingEmail}
                />
              </label>
              {mode !== "forgot" && (
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    required
                    minLength={mode === "signup" ? 8 : 1}
                    maxLength={128}
                  />
                </label>
              )}
              {error && (
                <p
                  className="error-text rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
                  role="alert"
                >
                  {error}
                </p>
              )}
              {message && (
                <p
                  className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success"
                  role="status"
                >
                  {message}
                </p>
              )}
              {pendingEmail && existingAccount && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={resent}
                  onClick={() => void resend()}
                >
                  {resent ? "Confirmation email sent" : "Resend confirmation email"}
                </Button>
              )}
              <Button disabled={busy} type="submit">
                {busy
                  ? "Please wait…"
                  : mode === "signup"
                    ? "Create account"
                    : mode === "forgot"
                      ? "Send reset link"
                      : "Sign in"}
              </Button>
            </form>
            {mode === "forgot" && (
              <Button
                variant="link"
                size="sm"
                className="mt-2 px-0"
                onClick={() => switchMode("login")}
              >
                Back to sign in
              </Button>
            )}
            {mode !== "forgot" && (
              <>
                <Button
                  variant="link"
                  size="sm"
                  className="forgot-password mt-2 px-0"
                  onClick={() => switchMode("forgot")}
                >
                  Forgot password?
                </Button>
                <div className="auth-divider">or continue with</div>
                <div className="social-buttons">
                  <Button
                    variant="outline"
                    className="google-button"
                    onClick={() => void social("google")}
                  >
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
              </>
            )}
            <p className="mt-6 text-center text-xs text-muted-foreground">
              {mode === "signup" ? "Already have an account?" : "New to StampFlow?"}{" "}
              <Button
                variant="link"
                size="sm"
                className="px-1"
                onClick={() => switchMode(mode === "signup" ? "login" : "signup")}
              >
                {mode === "signup" ? "Sign in" : "Create account"}
              </Button>
            </p>
            {!customerFlow && !next.startsWith("/join") && (
              <>
                <Button
                  variant="outline"
                  className="mt-3 w-full"
                  onClick={() => {
                    setDemoMode(true);
                    void navigate({ to: "/" });
                  }}
                >
                  Try demo
                </Button>
                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                  Demo uses sample data only. Sign in to see your real restaurant.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
