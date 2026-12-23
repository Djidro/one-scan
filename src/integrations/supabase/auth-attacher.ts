import { createMiddleware } from '@tanstack/react-start'
import { supabase } from './client'
import { withTimeoutFallback } from '@/lib/timeout'

// Must be registered as a global `functionMiddleware` in `src/start.ts`; otherwise
// the browser never attaches the bearer token to serverFn RPCs.
export const attachSupabaseAuth = createMiddleware({ type: 'function' }).client(
  async ({ next }) => {
    // A hung getSession() (auth lock / stale refresh) must not hang every
    // server call — waiter PIN calls need no auth token at all. After 2s
    // proceed without a token; owner calls then fail fast, not forever.
    const result = await withTimeoutFallback(supabase.auth.getSession(), 2000, null)
    const data = result?.data ?? { session: null }
    const token = data.session?.access_token
    return next({
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  },
)
