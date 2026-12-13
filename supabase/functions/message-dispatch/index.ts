// DISABLED BY DEFAULT. Placeholder for future automated WhatsApp/Email delivery.
// It never reports success unless a provider API accepted the message.
// Enabling requires ALL of: app_settings.<channel>_automation_enabled = true, provider secrets, and DISPATCH_SECRET.
// The WhatsApp Cloud API adapter below is UNTESTED (needs a Meta Business account + approved template).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, errorResponse, jsonResponse, log, timingSafeEqualStrings } from '../_shared/http.ts';

const env = (k: string) => Deno.env.get(k);
type Job = { id: string; restaurant_id: string; user_id: string; message: string; channel: string; workflow_id: string | null; dedupe_key: string };

async function sendWhatsApp(to: string, text: string): Promise<void> {
  const token = env('WHATSAPP_ACCESS_TOKEN'), phoneId = env('WHATSAPP_PHONE_NUMBER_ID'), template = env('WHATSAPP_TEMPLATE_NAME');
  if (!token || !phoneId || !template) throw new Error('WhatsApp credentials are not configured');
  const res = await fetch(`https://graph.facebook.com/${env('WHATSAPP_API_VERSION') ?? 'v21.0'}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: template, language: { code: env('WHATSAPP_TEMPLATE_LANG') ?? 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text }] }] } }),
  });
  if (!res.ok) throw new Error(`WhatsApp API rejected the message (${res.status})`);
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('origin'), env('ALLOWED_ORIGINS'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const secret = env('DISPATCH_SECRET');
  const presented = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!secret || !(await timingSafeEqualStrings(presented, secret))) return errorResponse(401, 'unauthorized', 'Not authorized', cors);
  const url = env('SUPABASE_URL'), service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !service) return errorResponse(500, 'not_configured', 'Supabase environment is incomplete', cors);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: settings } = await admin.from('app_settings').select('key,value');
  const flag = (k: string) => (settings ?? []).some((s: { key: string; value: unknown }) => s.key === k && s.value === true);
  const report: Record<string, string> = { Email: 'disabled: no email provider is implemented', WhatsApp: 'disabled' };
  if (flag('whatsapp_automation_enabled') && env('WHATSAPP_ACCESS_TOKEN')) {
    let sent = 0, failed = 0;
    const { data: jobs } = await admin.from('automation_jobs').select('*').eq('status', 'Queued').eq('channel', 'WhatsApp').lte('due_at', new Date().toISOString()).limit(50);
    for (const j of (jobs ?? []) as Job[]) {
      const { data: c } = await admin.from('customers').select('phone,marketing_consent').eq('restaurant_id', j.restaurant_id).eq('user_id', j.user_id).maybeSingle();
      const phone = (c?.phone ?? '').replace(/[^\d+]/g, '');
      if (!c?.marketing_consent || !phone.startsWith('+')) { await admin.from('automation_jobs').update({ status: 'Skipped' }).eq('id', j.id); continue; }
      try {
        await sendWhatsApp(phone.slice(1), j.message);
        await admin.from('message_logs').insert({ restaurant_id: j.restaurant_id, user_id: j.user_id, workflow_id: j.workflow_id, message: j.message, status: 'Sent via WhatsApp', dedupe_key: j.dedupe_key });
        await admin.from('automation_jobs').update({ status: 'Sent' }).eq('id', j.id); sent++;
      } catch (e) {
        log('message-dispatch', 'error', e instanceof Error ? e.message : 'send failed', { job: j.id });
        await admin.from('automation_jobs').update({ status: 'Failed' }).eq('id', j.id); failed++;
      }
    }
    report['WhatsApp'] = `processed: ${sent} sent, ${failed} failed`;
  } else if (flag('whatsapp_automation_enabled')) report['WhatsApp'] = 'disabled: WhatsApp credentials missing';
  return jsonResponse(200, report, cors);
});
