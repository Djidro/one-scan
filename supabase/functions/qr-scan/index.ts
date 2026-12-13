// POST { restaurant_id, qr_id?, token? } -> { table_label, token, counted }
// Guests are anonymous, so identity is a server-issued signed token (not a client-chosen id),
// and new sessions are rate-limited per hashed IP. Exceeding the quota never blocks the menu;
// the scan is simply not counted.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, errorResponse, jsonResponse, log, UUID_RE } from '../_shared/http.ts';
import { hashIp, signScanToken, verifyScanToken } from '../_shared/scan-token.ts';

const env = (k: string) => Deno.env.get(k);

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('origin'), env('ALLOWED_ORIGINS'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Use POST', cors);
  try {
    const url = env('SUPABASE_URL'), service = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !service) return errorResponse(500, 'not_configured', 'Scan service is not configured', cors);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    // Env secret wins; otherwise the key generated inside the database (Vault).
    const secret = env('SCAN_TOKEN_SECRET') || ((await admin.rpc('get_server_secret', { secret_name: 'scan_token_secret' })).data as string | null);
    if (!secret || secret.length < 32) return errorResponse(500, 'not_configured', 'Scan service is not configured', cors);
    const body = (await req.json().catch(() => null)) as { restaurant_id?: unknown; qr_id?: unknown; token?: unknown } | null;
    const rid = body?.restaurant_id;
    const qid = body?.qr_id ?? null;
    if (typeof rid !== 'string' || !UUID_RE.test(rid) || (qid !== null && (typeof qid !== 'string' || !UUID_RE.test(qid)))) {
      return errorResponse(400, 'bad_request', 'Invalid request', cors);
    }

    const existing = typeof body?.token === 'string' ? await verifyScanToken(secret, body.token, rid) : null;
    let sid = existing?.sid ?? null;
    let token = existing ? (body!.token as string) : '';
    let allowed = true;
    if (!sid) {
      const ip = (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0]!.trim();
      const { data } = await admin.rpc('consume_scan_quota', { p_ip_hash: await hashIp(secret, ip), p_restaurant: rid, p_limit: Number(env('SCAN_NEW_SESSIONS_PER_HOUR')) || 120 });
      allowed = data === true;
      sid = crypto.randomUUID();
      token = await signScanToken(secret, rid, sid);
    }
    let label: string | null = null;
    if (allowed) {
      const { data } = await admin.rpc('record_qr_scan', { rid, qid, session_id: sid });
      label = typeof data === 'string' ? data : null;
    } else {
      log('qr-scan', 'warn', 'scan quota exceeded; scan not counted', { rid });
      const { data } = await admin.rpc('get_qr_table_label', { rid, qid });
      label = typeof data === 'string' ? data : null;
    }
    return jsonResponse(200, { table_label: label ?? 'Collection', token, counted: allowed }, cors);
  } catch (e) {
    log('qr-scan', 'error', e instanceof Error ? e.message : 'unknown error');
    return errorResponse(500, 'internal', 'Scan could not be recorded', cors);
  }
});
