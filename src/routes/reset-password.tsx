import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/platform/brand";
import { supabase } from "@/integrations/supabase/client";
import { pageHead } from "@/lib/loyalty";
import { PasswordInput } from "@/components/platform/password-input";

export const Route = createFileRoute("/reset-password")({
  head: () => pageHead("Reset password","Set a new secure password for your StampFlow account.",{path:'/reset-password',noindex:true}),
  component: Reset,
});

const BAD_LINK = "This reset link is invalid, expired or already used. Go back to sign in and use Forgot password for a new one.";

function Reset() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("Checking your reset link…");
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void (async () => {
      const params = new URLSearchParams(window.location.search);
      const err = params.get("error_description") || params.get("error");
      if (err) { setMessage(BAD_LINK); return; }
      const tokenHash = params.get("token_hash");
      const code = params.get("code");
      let error: { message: string } | null = null;
      if (tokenHash) ({ error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash }));
      else if (code) ({ error } = await supabase.auth.exchangeCodeForSession(code));
      else { setMessage("Open the password reset link from your email to continue."); return; }
      if (error) { setMessage(BAD_LINK); return; }
      window.history.replaceState(null, "", window.location.pathname);
      setReady(true); setMessage("");
    })();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const password = String(fd.get("password") ?? "");
    if (password.length < 8 || password.length > 128) { setMessage("Use 8 to 128 characters."); return; }
    if (password !== fd.get("confirm")) { setMessage("Passwords must match."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) { setMessage(error.message); return; }
    setMessage("Password updated. Taking you to StampFlow…");
    setTimeout(() => void navigate({ to: "/" }), 1000);
  }

  return (
    <div className="auth-page stampflow-gate"><Brand />
      <div className="auth-card stampflow-gate-card">
        <h1>Set a new password</h1>
        {ready ? (
          <form className="form-grid" onSubmit={submit}>
            <PasswordInput label="New password" name="password" minLength={8} maxLength={128} required autoComplete="new-password" />
            <PasswordInput label="Confirm password" name="confirm" required autoComplete="new-password" />
            <Button disabled={busy}>{busy ? "Updating…" : "Update password"}</Button>
          </form>
        ) : null}
        {message && <p className="mt-4 text-sm" role="status">{message}</p>}
        <Button asChild variant="link" className="mt-4"><Link to="/auth" search={{ next: "/" }}>Back to sign in</Link></Button>
      </div>
    </div>
  );
}
