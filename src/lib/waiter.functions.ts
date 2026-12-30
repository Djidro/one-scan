import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { cleanEnvValue, isSupabaseSecretKey } from "@/integrations/supabase/env";
import { isValidWaiterPin, WAITER_LINK_MINUTES } from "./waiter-device";

/**
 * Waiter PIN device access. Cafe has ONE owner email; waiter creates
 * nothing. Owner creates waiter name + PIN + 20-min one-use link. Waiter
 * opens link, enters PIN only, gets a 180-day device session for that one
 * cafe. Tokens are random; only SHA-256 hashes reach the database, PIN is
 * bcrypt-hashed inside Postgres. Device calls use the anon client against
 * SECURITY DEFINER RPCs that validate the session hash every call.
 */

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function anonDb() {
  const url = cleanEnvValue(import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"]);
  const key = cleanEnvValue(
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"],
  );
  if (!url || !key || isSupabaseSecretKey(key)) throw new Error("StampFlow is not configured");
  return createClient(url, key, {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
          h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

const tokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{32,128}$/, "This link is not valid");
const pinSchema = z.string().refine(isValidWaiterPin, "PIN must be 4-8 numbers");

/** Owner: create waiter name + PIN, returns one-use link token once. */
export const createWaiterPinLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        restaurant_id: z.string().uuid(),
        name: z.string().trim().min(1).max(100),
        pin: pinSchema,
      })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const token = randomToken();
    const { data: rows, error } = await context.supabase.rpc(
      "create_waiter_pin_link" as never,
      {
        rid: data.restaurant_id,
        waiter_name: data.name,
        waiter_pin: data.pin,
        link_token_hash: await sha256Hex(token),
      } as never,
    );
    if (error) throw new Error(error.message);
    const row = (rows as { staff_id: string; expires_at: string }[] | null)?.[0];
    return {
      token,
      staff_id: row?.staff_id,
      expires_at: row?.expires_at,
      minutes: WAITER_LINK_MINUTES,
    };
  });

/** Owner: new link for existing waiter (new device), optional new PIN. */
export const reissueWaiterPinLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) =>
    z.object({ staff_id: z.string().uuid(), pin: pinSchema.optional() }).parse(v),
  )
  .handler(async ({ context, data }) => {
    const token = randomToken();
    const { data: rows, error } = await context.supabase.rpc(
      "reissue_waiter_pin_link" as never,
      {
        sid: data.staff_id,
        waiter_pin: data.pin ?? "",
        link_token_hash: await sha256Hex(token),
      } as never,
    );
    if (error) throw new Error(error.message);
    const row = (rows as { expires_at: string }[] | null)?.[0];
    return { token, expires_at: row?.expires_at, minutes: WAITER_LINK_MINUTES };
  });

export const revokeWaiterDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.rpc(
      "revoke_waiter_device" as never,
      {
        device_id: data.id,
      } as never,
    );
    if (error) throw new Error(error.message);
    return true;
  });

/** Waiter: PIN only. Returns device session token once (store on device). */
export const redeemWaiterPinLink = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    z
      .object({ token: tokenSchema, pin: pinSchema, device_label: z.string().max(100).default("") })
      .parse(v),
  )
  .handler(async ({ data }) => {
    const sessionToken = randomToken();
    const { data: rows, error } = await anonDb().rpc("redeem_waiter_pin_link", {
      link_token_hash: await sha256Hex(data.token),
      waiter_pin: data.pin,
      session_token_hash: await sha256Hex(sessionToken),
      device_label: data.device_label,
    });
    if (error) throw new Error(error.message);
    const row = (
      rows as
        | {
            restaurant_id: string;
            restaurant_name: string;
            waiter_name: string;
            session_expires_at: string;
          }[]
        | null
    )?.[0];
    if (!row) throw new Error("This link is not valid. Ask the owner for a new link.");
    return {
      token: sessionToken,
      name: row.waiter_name,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurant_name,
      expiresAt: row.session_expires_at,
    };
  });

const deviceSchema = z.object({ device_token: tokenSchema });

async function deviceRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await anonDb().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const getWaiterWorkspace = createServerFn({ method: "POST" })
  .validator((v: unknown) => deviceSchema.parse(v))
  .handler(async ({ data }) =>
    deviceRpc<never>("waiter_workspace", {
      session_hash: await sha256Hex(data.device_token),
    }),
  );

export const waiterLogout = createServerFn({ method: "POST" })
  .validator((v: unknown) => deviceSchema.parse(v))
  .handler(async ({ data }) => {
    await deviceRpc("waiter_logout", { session_hash: await sha256Hex(data.device_token) });
    return true;
  });

export const waiterOpenShift = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema.extend({ opening_cash: z.coerce.number().min(0).max(1000000), shift_id: z.string().uuid().optional(), opened_at: z.string().optional() }).parse(v),
  )
  .handler(async ({ data }) => {
    try {
      return await deviceRpc<string>("waiter_open_shift", {
        session_hash: await sha256Hex(data.device_token),
        opening: data.opening_cash,
        ...(data.shift_id ? { sid: data.shift_id, opened: data.opened_at ?? null } : {}),
      });
    } catch (e) {
      if (data.shift_id && e instanceof Error && /sid|function|schema/i.test(e.message))
        throw new Error("Offline shift sync needs the latest database update. Your shift stays saved on this device.");
      throw e;
    }
  });

export const waiterCloseShift = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema
      .extend({
        shift_id: z.string().uuid(),
        closing_cash: z.coerce.number().min(0).max(1000000),
        notes: z.string().max(1000).default(""),
        closed_at: z.string().optional(),
      })
      .parse(v),
  )
  .handler(async ({ data }) => {
    const args = {
      session_hash: await sha256Hex(data.device_token),
      sid: data.shift_id,
      closing: data.closing_cash,
      shift_notes: data.notes,
    };
    try {
      await deviceRpc("waiter_close_shift", data.closed_at ? { ...args, closed: data.closed_at } : args);
    } catch (e) {
      if (data.closed_at && e instanceof Error && /closed|function|schema/i.test(e.message))
        await deviceRpc("waiter_close_shift", args);
      else throw e;
    }
    return true;
  });

export const waiterPlacePosSale = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema
      .extend({
        shift_id: z.string().uuid(),
        cart: z
          .array(z.object({ id: z.string().uuid(), quantity: z.number().int().min(1).max(20) }))
          .min(1)
          .max(50),
        table_label: z.string().trim().max(40).default(""),
        customer_name: z.string().trim().max(100).default(""),
        payment_method: z.enum(["cash", "card"]),
        request_key: z.string().uuid().optional(),
      })
      .parse(v),
  )
  .handler(async ({ data }) => {
    const args = { session_hash: await sha256Hex(data.device_token), cart: data.cart, table_label: data.table_label, customer_label: data.customer_name, payment: data.payment_method, sid: data.shift_id };
    try { return await deviceRpc<number>("waiter_place_pos_order", { ...args, ...(data.request_key ? { request_key: data.request_key } : {}) }); }
    catch (e) { if (data.request_key && e instanceof Error && /request_key|function/i.test(e.message)) return deviceRpc<number>("waiter_place_pos_order", args); throw e; }
  });

export const waiterAcceptOrder = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema
      .extend({ id: z.string().uuid(), minutes: z.number().int().min(1).max(120) })
      .parse(v),
  )
  .handler(async ({ data }) =>
    deviceRpc<string>("waiter_accept_order", {
      session_hash: await sha256Hex(data.device_token),
      oid: data.id,
      minutes: data.minutes,
    }),
  );

export const waiterUpdateOrder = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema
      .extend({ id: z.string().uuid(), status: z.enum(["Ready", "Completed", "Cancelled"]), cancel_reason: z.string().trim().max(300).optional() })
      .parse(v),
  )
  .handler(async ({ data }) => {
    const saved = await deviceRpc<string>("waiter_update_order_status", {
      session_hash: await sha256Hex(data.device_token),
      oid: data.id,
      new_status: data.status,
      cancel_reason: data.cancel_reason ?? "",
    });
    if (saved !== data.status) throw new Error("Order status was not saved. Try again.");
    return saved;
  });

export const waiterToggleProduct = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema.extend({ id: z.string().uuid(), available: z.boolean() }).parse(v),
  )
  .handler(async ({ data }) => {
    await deviceRpc("waiter_toggle_product", {
      session_hash: await sha256Hex(data.device_token),
      pid: data.id,
      is_available: data.available,
    });
    return true;
  });

export const waiterRefundOrder = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    deviceSchema
      .extend({
        order_id: z.string().uuid(),
        amount: z.coerce.number().positive().max(1000000),
        reason: z.string().trim().min(3).max(500),
        payment_method: z.enum(["cash", "card"]),
      })
      .parse(v),
  )
  .handler(async ({ data }) =>
    deviceRpc<string>("waiter_refund_order", {
      session_hash: await sha256Hex(data.device_token),
      oid: data.order_id,
      refund_amount: data.amount,
      refund_reason: data.reason,
      refund_payment: data.payment_method,
    }),
  );
