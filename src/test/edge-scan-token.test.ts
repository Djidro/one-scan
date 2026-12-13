// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hashIp, signScanToken, verifyScanToken } from '../../supabase/functions/_shared/scan-token.ts';

const SECRET = 'a'.repeat(40);
const RID = '11111111-1111-4111-8111-111111111111';
const SID = '22222222-2222-4222-8222-222222222222';

describe('scan tokens', () => {
  it('round-trips a valid token', async () => {
    const token = await signScanToken(SECRET, RID, SID);
    expect((await verifyScanToken(SECRET, token, RID))?.sid).toBe(SID);
  });
  it('rejects a token for another restaurant', async () => {
    const token = await signScanToken(SECRET, RID, SID);
    expect(await verifyScanToken(SECRET, token, '33333333-3333-4333-8333-333333333333')).toBeNull();
  });
  it('rejects tampered payloads and wrong secrets', async () => {
    const token = await signScanToken(SECRET, RID, SID);
    const [v, body, sig] = token.split('.');
    const forged = btoa(JSON.stringify({ sid: 'x', rid: RID, iat: 1, exp: 9999999999 })).replace(/=+$/, '');
    expect(await verifyScanToken(SECRET, `${v}.${forged}.${sig}`, RID)).toBeNull();
    expect(await verifyScanToken('b'.repeat(40), `${v}.${body}.${sig}`, RID)).toBeNull();
    expect(await verifyScanToken(SECRET, 'garbage', RID)).toBeNull();
  });
  it('rejects expired tokens', async () => {
    const token = await signScanToken(SECRET, RID, SID, Date.now() - 31 * 24 * 3600 * 1000);
    expect(await verifyScanToken(SECRET, token, RID)).toBeNull();
  });
  it('refuses short secrets and hashes IPs deterministically without exposing them', async () => {
    await expect(signScanToken('short', RID, SID)).rejects.toThrow();
    const h = await hashIp(SECRET, '203.0.113.9');
    expect(h).toBe(await hashIp(SECRET, '203.0.113.9'));
    expect(h.includes('203')).toBe(false);
  });
});
