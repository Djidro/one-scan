// Shared HTTP helpers for Edge Functions. Pure Web APIs only (no Deno globals) so they are unit-testable.
export function corsHeaders(origin: string | null, allowedOrigins: string | undefined): Record<string, string> {
  const list = (allowedOrigins ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let allow = '*';
  if (list.length > 0) allow = origin !== null && list.includes(origin) ? origin : list[0] ?? '';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function jsonResponse(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

export function errorResponse(status: number, code: string, message: string, cors: Record<string, string>): Response {
  return jsonResponse(status, { error: { code, message } }, cors);
}

export function log(fn: string, level: 'info' | 'warn' | 'error', msg: string, fields: Record<string, unknown> = {}): void {
  // Never pass secrets or customer message text in `fields`.
  console.log(JSON.stringify({ ts: new Date().toISOString(), fn, level, msg, ...fields }));
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode('cmp'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const [x, y] = await Promise.all([crypto.subtle.sign('HMAC', key, enc.encode(a)), crypto.subtle.sign('HMAC', key, enc.encode(b))]);
  const xa = new Uint8Array(x), ya = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < xa.length; i++) diff |= (xa[i] ?? 0) ^ (ya[i] ?? 1);
  return diff === 0;
}
