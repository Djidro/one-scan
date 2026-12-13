import { describe, expect, it } from 'vitest';

// Read-only integration checks against the configured backend; never mutate
// restaurant/customer data and never use a privileged key in this test.
const url = import.meta.env['VITE_SUPABASE_URL'];
const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'];

async function request(path: string, body?: Record<string, unknown>) {
  return fetch(`${url}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

// Skipped (not failed) when no backend is configured, e.g. in CI without secrets.
describe.skipIf(!url || !key)('Public restaurant access boundaries', () => {
  it('denies anonymous reads of full restaurant records', async () => {
    const response = await request('restaurants?select=*');
    expect(response.ok).toBe(false);
    expect((await response.json() as { code: string }).code).toBe('42501');
  });

  it('denies anonymous reads of QR records and scan totals', async () => {
    const response = await request('qr_codes?select=*');
    expect(response.ok).toBe(false);
    expect((await response.json() as { code: string }).code).toBe('42501');
  });

  it('does not allow listing restaurants through the public lookup', async () => {
    const response = await request('rpc/get_public_restaurant', {});
    expect(response.ok).toBe(true);
    expect(await response.json()).toEqual([]);
  });

  it('returns only customer-facing details for one named restaurant', async () => {
    const response = await request('rpc/get_public_restaurant', { restaurant_slug: 'bella-casa' });
    expect(response.ok).toBe(true);
    const rows = await response.json() as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    const restaurant = rows[0];
    expect(restaurant?.['slug']).toBe('bella-casa');
    expect(restaurant).not.toHaveProperty('owner_id');
    expect(restaurant).not.toHaveProperty('birthday_enabled');
    expect(restaurant).not.toHaveProperty('timezone');
  });
});
describe.skipIf(!url || !key)('Privileged RPCs are not callable by guests', () => {
  it('denies anonymous record_qr_scan (only the qr-scan Edge Function may call it)', async () => {
    const response = await request('rpc/record_qr_scan', { rid: '11111111-1111-4111-8111-111111111111', session_id: crypto.randomUUID() });
    expect(response.ok).toBe(false);
  });
  it('denies anonymous place_order', async () => {
    const response = await request('rpc/place_order', { rid: '11111111-1111-4111-8111-111111111111', cart: [], table_label: 'T1' });
    expect(response.ok).toBe(false);
  });
});
