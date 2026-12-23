import { supabase } from '@/integrations/supabase/client';

// Records a QR scan through the qr-scan Edge Function. Identity is a server-signed token that is
// stored per restaurant; the browser never chooses its own scan session id.
export async function recordScan(restaurantId: string, qrId?: string): Promise<string | null> {
  // No QR id = plain menu visit: not a scan, and the server would otherwise
  // return some other QR's table label and overwrite the customer's table.
  if (!qrId) return null;
  const key = `scan-token:${restaurantId}`;
  try {
    const token = localStorage.getItem(key) ?? undefined;
    const { data, error } = await supabase.functions.invoke('qr-scan', {
      body: { restaurant_id: restaurantId, ...(qrId ? { qr_id: qrId } : {}), ...(token ? { token } : {}) },
    });
    if (error || !data) return null;
    const reply = data as { table_label?: unknown; token?: unknown };
    if (typeof reply.token === 'string' && reply.token) localStorage.setItem(key, reply.token);
    return typeof reply.table_label === 'string' ? reply.table_label : null;
  } catch {
    return null; // scanning must never block the menu
  }
}
