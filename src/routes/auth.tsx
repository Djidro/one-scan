import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { useSession } from "@/components/platform/session";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { notifyNewSignup } from "@/lib/telegram.functions";

export const Route = createFileRoute("/auth")({
  head: () => pageHead("Sign in", "Sign in to StampFlow with Google."),
  validateSearch: z.object({
    next: z.string().refine((v) => v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")).catch("/").default("/"),
  }),
  component: Auth,
});

function Auth() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const { user, setDemoMode } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const customerFlow = next.startsWith("/restaurant/");

  useEffect(() => { document.title = "Sign in | StampFlow"; }, []);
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
    void navigate({ to: saved?.startsWith("/") && !saved.startsWith("//") && !saved.includes("\\") ? saved : next });
  }, [navigate, next]);

  const handledUser = useRef<string | null>(null);
  useEffect(() => {
    if (!user || handledUser.current === user.id) return;
    handledUser.current = user.id;
    // Telegram "new signup" alert: only on return from a Google OAuth
    // round-trip started on this page. A page refresh, session restore
    // or normal login has no flag and never alerts; the server also
    // verifies the account was just created and claims once per user.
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

  return (
    <div className="auth-page stampflow-gate"><Brand />
      <div className="auth-card stampflow-gate-card">
        <h1>Welcome to StampFlow</h1>
        <p>Sign in or create your account with Google. No password needed.</p>
        {error && <p className="error-text rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" role="alert">{error}</p>}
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
            {busy ? "Opening Google…" : "Continue with Google"}
          </Button>
        </div>
        {!customerFlow && !next.startsWith("/join") && (<>
          <Button variant="outline" className="mt-3 w-full" onClick={() => { setDemoMode(true); void navigate({ to: "/" }); }}>Try demo</Button>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">Demo uses sample data only. Sign in to see your real restaurant.</p>
        </>)}
      </div>
    </div>
  );
}
