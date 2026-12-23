/** Waiter PIN device access: owner creates name+PIN, waiter enters PIN only. */
export const WAITER_DEVICE_KEY = "stampflow-waiter-device";
export const WAITER_LINK_MINUTES = 20;
export const WAITER_SESSION_DAYS = 180;

export type WaiterDevice = {
  token: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  expiresAt: string;
};

export function isValidWaiterPin(pin: string): boolean {
  return /^[0-9]{4,8}$/.test(pin);
}

export function parseWaiterDevice(raw: string | null): WaiterDevice | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<WaiterDevice>;
    if (
      typeof v.token !== "string" ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(v.token) ||
      typeof v.restaurantId !== "string" ||
      typeof v.expiresAt !== "string" ||
      Date.parse(v.expiresAt) <= Date.now()
    )
      return null;
    return {
      token: v.token,
      name: typeof v.name === "string" ? v.name : "Waiter",
      restaurantId: v.restaurantId,
      restaurantName: typeof v.restaurantName === "string" ? v.restaurantName : "",
      expiresAt: v.expiresAt,
    };
  } catch {
    return null;
  }
}

export function loadWaiterDevice(): WaiterDevice | null {
  if (typeof localStorage === "undefined") return null;
  return parseWaiterDevice(localStorage.getItem(WAITER_DEVICE_KEY));
}

export function saveWaiterDevice(device: WaiterDevice): void {
  localStorage.setItem(WAITER_DEVICE_KEY, JSON.stringify(device));
}

export function clearWaiterDevice(): void {
  localStorage.removeItem(WAITER_DEVICE_KEY);
}
