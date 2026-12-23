import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isPlatformAdmin, PLATFORM_ADMIN_EMAIL } from '@/lib/admin';

describe('platform admin alerts', () => {
  it('only Djidro email is platform admin', () => {
    expect(isPlatformAdmin(PLATFORM_ADMIN_EMAIL)).toBe(true);
    expect(isPlatformAdmin(' NadjibHarera@Gmail.com ')).toBe(true);
    expect(isPlatformAdmin('someone@example.com')).toBe(false);
    expect(isPlatformAdmin(null)).toBe(false);
    expect(isPlatformAdmin(undefined)).toBe(false);
  });
  it('migration records signups and cafes, locked to confirmed admin email', () => {
    const sql = readFileSync('supabase/migrations/20261223200000_admin_alerts.sql', 'utf8');
    expect(sql).toContain('AFTER INSERT ON auth.users');
    expect(sql).toContain('AFTER INSERT ON public.restaurants');
    expect(sql).toContain("lower(u.email) = 'nadjibharera@gmail.com'");
    expect(sql).toContain('email_confirmed_at IS NOT NULL');
    expect(sql).toContain("auth.jwt() ->> 'email'");
    expect(sql).toContain('REVOKE ALL ON public.admin_notifications FROM PUBLIC, anon, authenticated');
    expect(sql).not.toMatch(/CREATE POLICY.*admin_notifications/);
    expect(sql).toContain('get_admin_alerts');
    expect(sql).toContain('owner_email');
  });
  it('server function checks verified claims, never client email', () => {
    const fn = readFileSync('src/lib/admin.functions.ts', 'utf8');
    expect(fn).toContain("context.claims['email']");
    expect(fn).toContain('requireSupabaseAuth');
  });
});
