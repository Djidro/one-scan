import { describe, expect, it } from 'vitest';
import { cleanEnvValue } from '@/integrations/supabase/env';

describe('cleanEnvValue', () => {
  it('strips a pasted .env NAME= prefix', () => {
    expect(cleanEnvValue('VITE_SUPABASE_URL=https://abc.supabase.co')).toBe('https://abc.supabase.co');
    expect(cleanEnvValue('SUPABASE_PUBLISHABLE_KEY=sb_publishable_x')).toBe('sb_publishable_x');
  });
  it('leaves clean values and undefined alone', () => {
    expect(cleanEnvValue('https://abc.supabase.co')).toBe('https://abc.supabase.co');
    expect(cleanEnvValue(undefined)).toBeUndefined();
    expect(cleanEnvValue('  "https://abc.supabase.co" ')).toBe('https://abc.supabase.co');
  });
});
