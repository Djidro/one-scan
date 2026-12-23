import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import {
  isPlatformAdmin,
  type AdminAlerts,
  type SupportInbox,
  type SupportMessageStatus,
} from './admin';

// Platform alerts are only for the StampFlow owner. The email comes from
// the verified JWT claims (never from client input), and the database RPC
// checks it again against auth.users with a confirmed email.
function requirePlatformAdmin(context: { claims: Record<string, unknown> }) {
  const email = typeof context.claims['email'] === 'string' ? context.claims['email'] : null;
  if (!isPlatformAdmin(email)) throw new Error('Not available for this account.');
}
export const getAdminAlerts = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminAlerts> => {
    requirePlatformAdmin(context as never);
    const { data, error } = await context.supabase.rpc('get_admin_alerts' as never);
    if (error) throw new Error(error.message);
    return data as AdminAlerts;
  });
export const markAdminAlertsRead = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    requirePlatformAdmin(context as never);
    const { error } = await context.supabase.rpc('mark_admin_alerts_read' as never);
    if (error) throw new Error(error.message);
    return true;
  });
export const getSupportInbox = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SupportInbox> => {
    requirePlatformAdmin(context as never);
    const { data, error } = await context.supabase.rpc('get_support_inbox' as never);
    if (error) throw new Error(error.message);
    return data as SupportInbox;
  });
export const setSupportMessageStatus = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) => {
    const o = v as { id?: unknown; status?: unknown };
    if (typeof o?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(o.id))
      throw new Error('Invalid message.');
    if (o.status !== 'read' && o.status !== 'replied' && o.status !== 'closed' && o.status !== 'new')
      throw new Error('Invalid status.');
    return { id: o.id, status: o.status as SupportMessageStatus };
  })
  .handler(async ({ context, data }) => {
    requirePlatformAdmin(context as never);
    const { error } = await context.supabase.rpc('set_support_message_status' as never, {
      p_id: data.id,
      p_status: data.status,
    } as never);
    if (error) throw new Error(error.message);
    return true;
  });
