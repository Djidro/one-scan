import { describe, expect, it } from 'vitest';
import { CURRENCIES, canRedeem, money, orderSchema, registrationSchema, totalCart } from '@/lib/loyalty';
import { csv } from '@/lib/management';

describe('Loyalty safeguards', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  it('rejects an expired reward, including the exact expiry instant', () => {
    expect(canRedeem('2026-12-07T12:00:00Z', null, now)).toBe(false);
    expect(canRedeem('2026-12-08T12:00:00Z', null, now)).toBe(true);
  });
  it('rejects an already redeemed reward', () => {
    expect(canRedeem('2026-12-08T12:00:00Z', '2026-12-06T12:00:00Z', now)).toBe(false);
  });
  it('requires privacy consent for registration', () => {
    const input = { full_name: 'Test Customer', email: 'test@example.com', phone: '+15550123456', birthday: '', marketing_consent: false };
    expect(registrationSchema.safeParse({ ...input, privacy_consent: false }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...input, privacy_consent: true }).success).toBe(true);
  });
  it('validates cart quantities and rejects empty carts', () => {
    const input = { rid: '11111111-1111-4111-8111-111111111111', table_label: 'Table 1' };
    expect(orderSchema.safeParse({ ...input, cart: [] }).success).toBe(false);
    expect(orderSchema.safeParse({ ...input, cart: [{ id: input.rid, quantity: 21 }] }).success).toBe(false);
    expect(orderSchema.safeParse({ ...input, cart: [{ id: input.rid, quantity: 20 }] }).success).toBe(true);
  });
  it('calculates item quantities with currency rounding', () => {
    expect(totalCart([{ price: 12.5, quantity: 2 }, { price: 3.25, quantity: 1 }])).toBe(28.25);
    expect(totalCart([{ price: 1.5, quantity: 1 }, { price: 2.5, quantity: 1 }, { price: 1.2, quantity: 1 }])).toBe(5.2);
    expect(CURRENCIES).toContain('OMR');
    expect(money(5.2, 'OMR')).toContain('5.200');
  });
  it('neutralizes spreadsheet formulas in exported customer fields', () => {
    expect(csv([['=1+1', 'a"b', null]])).toBe('"\'=1+1","a""b",""');
  });
});
