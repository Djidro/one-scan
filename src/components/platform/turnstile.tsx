import { useEffect, useRef, useState } from "react";
import { captchaSiteKey } from "@/lib/auth-security";

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: TurnstileApi } }

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | undefined;
function loadScript() {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { loading = undefined; script.remove(); reject(new Error("captcha")); };
    document.head.appendChild(script);
  });
  return loading;
}

/** Renders nothing until VITE_TURNSTILE_SITE_KEY is set. Tokens are single
 * use: change this component's `key` after each auth request. */
export function Turnstile({ onToken }: { onToken: (token: string) => void }) {
  const siteKey = captchaSiteKey();
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!siteKey) return;
    let widget: string | undefined;
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !box.current || !window.turnstile) return;
      widget = window.turnstile.render(box.current, {
        sitekey: siteKey,
        theme: "dark",
        callback: (token: string) => { setFailed(false); onToken(token); },
        "expired-callback": () => onToken(""),
        "error-callback": () => { onToken(""); setFailed(true); },
      });
    }).catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (widget) window.turnstile?.remove(widget);
    };
  }, [siteKey, onToken]);
  if (!siteKey) return null;
  return (
    <div>
      <div ref={box} />
      {failed && <p className="error-text text-sm" role="alert">Security check could not load. Disable content blockers and reload.</p>}
    </div>
  );
}
