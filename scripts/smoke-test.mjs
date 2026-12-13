#!/usr/bin/env node
// Plain-language end-to-end check of your DEPLOYED Supabase backend. No dependencies.
// Usage: node scripts/smoke-test.mjs        (reads .env)   or set VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY
import { existsSync, readFileSync } from 'node:fs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const url = (process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
if (!url || !key || url.includes('YOUR-PROJECT-REF')) {
  console.error('Fill VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env first (see SETUP.md step 0).');
  process.exit(2);
}
const DEMO = '11111111-1111-4111-8111-111111111111';
const h = { apikey: key, 'Content-Type': 'application/json' };
const call = (path, init = {}) => fetch(`${url}${path}`, { ...init, headers: { ...h, ...(init.headers || {}) } });
const rpc = (name, body) => call(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });
const fn = (name, body, headers = {}) => call(`/functions/v1/${name}`, { method: 'POST', body: JSON.stringify(body), headers });

let failed = 0;
async function check(name, fixHint, f) {
  try {
    const r = await f();
    if (r === true) console.log(`  PASS  ${name}`);
    else { failed++; console.log(`  FAIL  ${name}\n        -> ${r || fixHint}`); }
  } catch (e) { failed++; console.log(`  FAIL  ${name}\n        -> ${e.message}. ${fixHint}`); }
}

console.log(`\nChecking ${url}\n`);
await check('Supabase is reachable and the key is accepted', 'Check VITE_SUPABASE_URL and the publishable key in .env.', async () => {
  const r = await call('/rest/v1/', {}); return r.status < 400 || `HTTP ${r.status}`;
});
await check('Database migrations applied (demo restaurant exists)', 'Run: npx supabase db push', async () => {
  const r = await rpc('get_public_restaurant', { restaurant_slug: 'bella-casa' }); const d = await r.json();
  return (r.ok && Array.isArray(d) && d.length === 1) || `HTTP ${r.status}`;
});
await check('Public menu is readable by guests', 'Re-run migrations (menu_products grant/policy).', async () => {
  const r = await call(`/rest/v1/menu_products?select=id&restaurant_id=eq.${DEMO}&limit=1`); const d = await r.json();
  return (r.ok && Array.isArray(d) && d.length > 0) || `HTTP ${r.status}`;
});
await check('SECURITY: guests cannot read the restaurants table', 'Migration 20261209100000 not applied.', async () => (await call('/rest/v1/restaurants?select=*')).ok ? 'Guests CAN read restaurants!' : true);
await check('SECURITY: guests cannot read orders or customers', 'Migration 20261209100000 not applied.', async () => {
  for (const t of ['orders', 'customers']) { const r = await call(`/rest/v1/${t}?select=*`); const d = await r.json().catch(() => null); if (r.ok && Array.isArray(d) && d.length) return `Guests can read ${t}!`; } return true;
});
await check('SECURITY: guests cannot call record_qr_scan or place_order directly', 'Migration 20261209100000/100200 not applied.', async () => {
  if ((await rpc('record_qr_scan', { rid: DEMO, session_id: crypto.randomUUID() })).ok) return 'record_qr_scan is open to guests!';
  if ((await rpc('place_order', { rid: DEMO, cart: [], table_label: 'T1' })).ok) return 'place_order is open to guests!'; return true;
});
let token = '';
await check('qr-scan function: records a scan and issues a signed token', 'Deploy it: npx supabase functions deploy qr-scan --no-verify-jwt; set SCAN_TOKEN_SECRET (32+ chars).', async () => {
  const r = await fn('qr-scan', { restaurant_id: DEMO }); const d = await r.json();
  if (!r.ok) return `HTTP ${r.status} ${JSON.stringify(d)}`; token = d.token;
  return (typeof d.table_label === 'string' && typeof d.token === 'string') || 'Unexpected reply';
});
await check('qr-scan function: forged token is not trusted (gets a fresh session)', 'Check SCAN_TOKEN_SECRET handling.', async () => {
  const r = await fn('qr-scan', { restaurant_id: DEMO, token: 'v1.e30.AAAA' }); const d = await r.json();
  return (r.ok && d.token && d.token !== 'v1.e30.AAAA') || 'Forged token accepted';
});
await check('qr-scan function: valid token is reused', 'Check SCAN_TOKEN_SECRET.', async () => {
  if (!token) return 'No token from earlier step';
  const d = await (await fn('qr-scan', { restaurant_id: DEMO, token })).json(); return d.token === token || 'Token was not reused';
});
await check('menu-assistant function is deployed and refuses guests', 'Deploy it: npx supabase functions deploy menu-assistant --no-verify-jwt', async () => {
  const r = await fn('menu-assistant', { restaurant_id: DEMO, message: 'hi' }); return r.status === 401 || `Expected 401, got ${r.status}`;
});
await check('Browser (CORS) preflight is allowed for the functions', 'Check ALLOWED_ORIGINS secret.', async () => {
  const r = await fetch(`${url}/functions/v1/menu-assistant`, { method: 'OPTIONS', headers: { Origin: process.env.SITE_ORIGIN || 'http://localhost:3000', 'Access-Control-Request-Method': 'POST' } });
  return r.status < 300 || `HTTP ${r.status}`;
});

console.log(failed ? `\n${failed} check(s) FAILED. Fix the "->" hints above and run again.\n` : '\nAll checks passed. (The Gemini answer itself needs a signed-in user: see TESTING.md step 4.)\n');
process.exit(failed ? 1 : 0);
