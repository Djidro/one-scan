import { useEffect } from "react";
export function PwaWakeLock() {
  useEffect(() => {
    if ("serviceWorker" in navigator && location.protocol === "https:")
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then((reg) => reg.update())
        .catch(() => {});
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== "visible" || lock) return;
      try { lock = await navigator.wakeLock?.request("screen"); lock?.addEventListener("release", () => { lock = null; }); } catch {}
    };
    const onVis = () => { if (document.visibilityState === "visible") void acquire(); };
    void acquire();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pointerdown", acquire);
    return () => { stopped = true; document.removeEventListener("visibilitychange", onVis); window.removeEventListener("pointerdown", acquire); void lock?.release().catch(() => {}); };
  }, []);
  return null;
}
