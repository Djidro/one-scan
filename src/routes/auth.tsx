import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { useSession } from "@/components/platform/session";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { parseAuthForm } from "@/lib/auth-form";
import { validateSignupEmail } from "@/lib/signup.functions";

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
  const [prefillEmail, setPrefillEmail] = useState("");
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

  // Google / new session: continue immediately.
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user) goNext();
    });
    return () => subscription.unsubscribe();
  }, [goNext]);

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
        // Real email only: server checks the domain accepts mail (MX)
        // before the account is created, since confirmation is off.
        const emailCheck = await validateSignupEmail({ data: { email } });
        if (!emailCheck.ok) throw new Error(emailCheck.message);
        // No email confirmation: account is usable immediately.
        const r = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name } },
        });
        if (r.error) throw r.error;
        if (r.data.session) {
          goNext();
          return;
        }
        // Session not returned (e.g. dashboard setting not yet off):
        // sign in straight away instead of a waiting screen.
        const signIn = await supabase.auth.signInWithPassword({ email, password });
        if (!signIn.error && signIn.data.session) {
          goNext();
          return;
        }
        const existing =
          !!r.data.user &&
          Array.isArray(r.data.user.identities) &&
          r.data.user.identities.length === 0;
        setPrefillEmail(email);
        setMode("login");
        setMessage(
          existing
            ? "This email already has a StampFlow account. Sign in with your password, or use Forgot password."
            : "Account created. Sign in with your password to continue.",
        );
      } else {
        const r = await supabase.auth.signInWithPassword({ email, password });
        if (r.error) throw r.error;
        if (r.data.session) goNext();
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

  const switchMode = (m: "login" | "signup" | "forgot") => {
    setMode(m);
    setError("");
    setMessage("");
  };

  return (
    <div className="auth-page stampflow-gate">
      <Brand />
      <div className="auth-card stampflow-gate-card">
        <h1>
          {mode === "signup"
            ? "Create your account"
            : mode === "forgot"
              ? "Reset your password"
              : "Welcome back"}
        </h1>
        <p>
          {mode === "signup"
            ? "Your next connection starts here."
            : "Good food brings people together. Keep them coming back."}
        </p>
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
                defaultValue={prefillEmail}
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
      </div>
    </div>
  );
}
