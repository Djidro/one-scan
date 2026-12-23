import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { isPlatformAdmin, type AdminAlerts } from './admin';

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
