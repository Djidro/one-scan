import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getWorkspace, type Workspace } from "@/lib/platform.functions";
import { getWaiterWorkspace } from "@/lib/waiter.functions";
import { withTimeout, withTimeoutFallback } from "@/lib/timeout";
import { isVerifiedUser } from "@/lib/auth-flow";
import {
  clearWaiterDevice,
  loadWaiterDevice,
  saveWaiterDevice,
  type WaiterDevice,
} from "@/lib/waiter-device";

type SessionValue = {
  user: User | null;
  ready: boolean;
  restaurantId: string;
  selectRestaurant: (id: string) => void;
  demoMode: boolean;
  setDemoMode: (v: boolean) => void;
  waiterDevice: WaiterDevice | null;
  setWaiterDevice: (d: WaiterDevice | null) => void;
};
const SessionContext = createContext<SessionValue>({
  user: null,
  ready: false,
  restaurantId: "",
  selectRestaurant: () => {},
  demoMode: false,
  setDemoMode: () => {},
  waiterDevice: null,
  setWaiterDevice: () => {},
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [restaurantId, setRestaurantId] = useState("");
  const [demoMode, setDemoModeState] = useState(false);
  const [waiterDevice, setWaiterDeviceState] = useState<WaiterDevice | null>(null);
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => {
    let mounted = true;
    setRestaurantId(localStorage.getItem("workspace-restaurant") ?? "");
    setDemoModeState(sessionStorage.getItem("one-scan-demo") === "1");
    const device = loadWaiterDevice();
    setWaiterDeviceState(device);
    // Never gate the waiter screen on the auth network call: a waiter
    // device has no Supabase session at all, and getUser() can hang
    // (stale session refresh / auth lock held by another tab), leaving
    // "Loading StampFlow…" forever. Ready immediately when there is a
    // waiter device or no stored owner session; otherwise wait only for
    // the timed getSession() below (max 3s, never forever).
    const hasStoredSession = Object.keys(localStorage).some(
      (k) => k.startsWith("sb-") && k.endsWith("-auth-token"),
    );
    if (device || !hasStoredSession) setReady(true);
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") {
        if (session?.user && isVerifiedUser(session.user)) setUser(session.user);
        setReady(true);
        return;
      }
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      setUser(session?.user && isVerifiedUser(session.user) ? session.user : null);
      setReady(true);
      if (session?.user && isVerifiedUser(session.user)) {
        setDemoModeState(false);
        sessionStorage.removeItem("one-scan-demo");
      }
      if (event === "SIGNED_OUT") {
        qc.clear();
        const path = window.location.pathname;
        if (!path.startsWith("/restaurant/") && !loadWaiterDevice())
          void router.navigate({ to: "/", replace: true });
      } else void qc.invalidateQueries();
      void router.invalidate();
    });
    void withTimeoutFallback(supabase.auth.getSession(), 3000, null)
      .then((result) => {
        if (!mounted) return;
        if (result?.data.session?.user && isVerifiedUser(result.data.session.user)) setUser(result.data.session.user);
        setReady(true);
      })
      .catch(() => {});
    void withTimeoutFallback(supabase.auth.getUser(), 8000, null)
      .then((result) => {
        if (mounted && result?.data.user && isVerifiedUser(result.data.user)) setUser(result.data.user);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [router, qc]);
  function selectRestaurant(id: string) {
    setRestaurantId(id);
    localStorage.setItem("workspace-restaurant", id);
  }
  function setDemoMode(v: boolean) {
    setDemoModeState(v);
    if (v) sessionStorage.setItem("one-scan-demo", "1");
    else sessionStorage.removeItem("one-scan-demo");
  }
  function setWaiterDevice(d: WaiterDevice | null) {
    setWaiterDeviceState(d);
    if (d) {
      saveWaiterDevice(d);
      selectRestaurant(d.restaurantId);
    } else clearWaiterDevice();
    void qc.invalidateQueries({ queryKey: ["workspace"] });
  }
  return (
    <SessionContext.Provider
      value={{
        user,
        ready,
        restaurantId,
        selectRestaurant,
        demoMode,
        setDemoMode,
        waiterDevice,
        setWaiterDevice,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
export const useSession = () => useContext(SessionContext);
export function useWorkspace() {
  const { user, restaurantId, waiterDevice } = useSession();
  const deviceOnly = !user && !!waiterDevice;
  return useQuery({
    queryKey: [
      "workspace",
      user?.id ?? (deviceOnly ? `device:${waiterDevice.restaurantId}` : null),
      restaurantId,
    ],
    queryFn: async (): Promise<Workspace> => {
      const snapKey = `stampflow-workspace-${user?.id ?? waiterDevice?.restaurantId ?? "anon"}-${restaurantId}`;
      try {
        const fresh = deviceOnly
          ? await withTimeout(getWaiterWorkspace({ data: { device_token: waiterDevice.token } }), 20000, "Waiter workspace took too long to load. Check internet and try again.")
          : ((await getWorkspace({ data: restaurantId ? { restaurant_id: restaurantId } : {} })) as Workspace);
        try { localStorage.setItem(snapKey, JSON.stringify(fresh)); } catch { /* full/blocked */ }
        return fresh as Workspace;
      } catch (e) {
        try { const snap = localStorage.getItem(snapKey); if (snap) return JSON.parse(snap) as Workspace; } catch { /* ignore */ }
        throw e;
      }
    },
    enabled: !!user || deviceOnly,
    staleTime: 0,
    refetchInterval: user || deviceOnly ? 3000 : false,
    refetchIntervalInBackground: true,
    retry: 1,
  });
}
