import { describe, expect, it } from 'vitest';
import { parseAuthForm } from '@/lib/auth-form';

describe('auth form', () => {
  it('forgot password needs only email, no password field', () => {
    const r = parseAuthForm('forgot', { email: 'owner@example.com' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe('owner@example.com');
  });
  it('forgot password rejects bad email clearly', () => {
    const r = parseAuthForm('forgot', { email: 'not-an-email' });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.message).toMatch(/valid email/i);
  });
  it('login still requires password', () => {
    expect(parseAuthForm('login', { email: 'a@b.com', password: '' }).success).toBe(false);
  });
  it('signup still requires 8+ password and name', () => {
    expect(parseAuthForm('signup', { email: 'a@b.com', password: 'short', name: 'Ab' }).success).toBe(false);
    expect(parseAuthForm('signup', { email: 'a@b.com', password: 'longenough', name: 'Ab' }).success).toBe(true);
  });
});
