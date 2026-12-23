import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getWorkspace, type Workspace } from "@/lib/platform.functions";
import { getWaiterWorkspace } from "@/lib/waiter.functions";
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
    setWaiterDeviceState(loadWaiterDevice());
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      setUser(session?.user ?? null);
      setReady(true);
      if (session?.user) {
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
    void supabase.auth
      .getUser()
      .then(({ data }) => {
        if (mounted) {
          setUser(data.user);
          setReady(true);
        }
      })
      .catch(() => {
        if (mounted) setReady(true);
      });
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
      if (deviceOnly)
        return await getWaiterWorkspace({ data: { device_token: waiterDevice.token } });
      return (await getWorkspace({
        data: restaurantId ? { restaurant_id: restaurantId } : {},
      })) as Workspace;
    },
    enabled: !!user || deviceOnly,
    staleTime: 10000,
    refetchInterval: user || deviceOnly ? 8000 : false,
    retry: 1,
  });
}
