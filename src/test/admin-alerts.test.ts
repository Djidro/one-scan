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

describe('support inbox in platform alerts', () => {
  it('migration RPCs are owner-only via is_platform_admin', () => {
    const sql = readFileSync('supabase/migrations/20261223214000_support_inbox.sql', 'utf8');
    expect(sql).toContain('get_support_inbox');
    expect(sql).toContain('set_support_message_status');
    expect(sql.match(/is_platform_admin\(\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(sql).toContain("status = 'new'");
    expect(sql).toContain("'read','replied','closed'");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.get_support_inbox() FROM PUBLIC');
    expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.get_support_inbox\(\) TO anon/);
    expect(sql).not.toMatch(/CREATE POLICY.*support_messages/);
  });
  it('server functions check verified claims and validate status', () => {
    const fn = readFileSync('src/lib/admin.functions.ts', 'utf8');
    expect(fn).toContain('getSupportInbox');
    expect(fn).toContain('setSupportMessageStatus');
    expect(fn).toContain("o.status !== 'read'");
    expect(fn).toContain('requirePlatformAdmin(context as never)');
  });
  it('UI lists name email cafe message date with mark read/replied', () => {
    const ui = readFileSync('src/components/platform/admin-section.tsx', 'utf8');
    expect(ui).toContain('Support messages');
    expect(ui).toContain('m.email');
    expect(ui).toContain('m.cafe');
    expect(ui).toContain('m.message');
    expect(ui).toContain('Mark read');
    expect(ui).toContain('Mark replied');
    expect(ui).toContain('inbox.data.unread');
  });
});
