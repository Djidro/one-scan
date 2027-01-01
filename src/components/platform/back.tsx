import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";

export function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="back-btn" onClick={onClick}>
      <ArrowLeft aria-hidden="true" /> {label}
    </button>
  );
}

/** Makes browser/phone Back close an open in-page view instead of leaving the page. */
export function useBackClose(open: boolean, onBack: () => void) {
  const id = useId();
  const active = useRef(false);
  const back = useRef(onBack);
  back.current = onBack;
  const [arm, setArm] = useState(0);
  useEffect(() => {
    if (!open) return;
    active.current = true;
    if (window.history.state?.sfOverlay !== id)
      window.history.pushState({ ...window.history.state, sfOverlay: id }, "");
    const onPop = () => {
      back.current();
      setArm((n) => n + 1); // re-arm if a previous view is still open
    };
    window.addEventListener("popstate", onPop);
    return () => {
      active.current = false;
      window.removeEventListener("popstate", onPop);
      // Deferred so a StrictMode re-run or a link navigation is not undone.
      setTimeout(() => {
        if (!active.current && window.history.state?.sfOverlay === id) window.history.back();
      }, 0);
    };
  }, [open, id, arm]);
}
