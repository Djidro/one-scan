// Browser (and SSR) Supabase client. Uses only the *publishable* key; row-level
// security protects the data. Never import the service-role key here.
//
// Import like this:  import { supabase } from "@/integrations/supabase/client";
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { cleanEnvValue, isSupabaseSecretKey } from './env';

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (isNewSupabaseApiKey(supabaseKey) && headers.get('Authorization') === `Bearer ${supabaseKey}`) {
      headers.delete('Authorization');
    }

    headers.set('apikey', supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

// Server-side env access that is safe in the browser bundle (where `process` is undefined).
function serverEnv(name: string): string | undefined {
  return typeof process !== 'undefined' ? process.env[name] : undefined;
}

function createSupabaseClient() {
  // Client bundle: Vite replaces import.meta.env at build time.
  // SSR/server runtime: fall back to process.env.
  const SUPABASE_URL = cleanEnvValue(import.meta.env['VITE_SUPABASE_URL'] || serverEnv('SUPABASE_URL'));
  const SUPABASE_PUBLISHABLE_KEY =
    cleanEnvValue(import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] || serverEnv('SUPABASE_PUBLISHABLE_KEY'));

  // A secret/service-role key pasted into a VITE_* variable would ship in
  // the browser bundle and bypass RLS. Refuse to use it (rotate it if this
  // ever fires on a deployed build: it was already exposed).
  if (isSupabaseSecretKey(SUPABASE_PUBLISHABLE_KEY)) {
    console.error('[Supabase] VITE_SUPABASE_PUBLISHABLE_KEY holds a secret/service-role key. Use the publishable key and rotate the exposed secret.');
    return createClient<Database>('https://placeholder.supabase.co', 'placeholder-publishable-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    const missing = [
      ...(!SUPABASE_URL ? ['VITE_SUPABASE_URL'] : []),
      ...(!SUPABASE_PUBLISHABLE_KEY ? ['VITE_SUPABASE_PUBLISHABLE_KEY'] : []),
    ];
    const message = `Missing Supabase environment variable(s): ${missing.join(', ')}. Copy .env.example to .env and fill in your Supabase project values.`;
    console.error(`[Supabase] ${message}`);
    // Do not throw: the public demo dashboard must still render when the host
    // was built without VITE_* vars (e.g. first Git-based Vercel deploy).
    // Auth/data calls will fail gracefully until the vars are set + redeployed.
    return createClient<Database>('https://placeholder.supabase.co', 'placeholder-publishable-key', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  return createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: {
      fetch: createSupabaseFetch(SUPABASE_PUBLISHABLE_KEY),
    },
    auth: {
      // PKCE everywhere (Google, email confirmation, password reset).
      // detectSessionInUrl off: /auth, /auth/confirm and /reset-password
      // exchange the code / verify token_hash themselves, exactly once,
      // so confirmation never races a background auto-exchange.
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});
