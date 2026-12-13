# Guidance for coding agents

ONE SCAN is an independent app: React + TypeScript (TanStack Start) on a Supabase backend
(PostgreSQL, Auth, Storage, Edge Functions) with Google Gemini for the menu assistant.
No hosting-platform wrapper is required.

## Hard rules
- Never put service-role keys, the Gemini key or `SCAN_TOKEN_SECRET` in browser code or `VITE_*` variables.
- AI calls run only in `supabase/functions/menu-assistant`; keep providers behind `_shared/ai/provider.ts`.
- Never report a message as delivered unless a real provider accepted it.
- New tables/functions must `GRANT` explicitly (default privileges are revoked) and have RLS enabled.
- Run `bun run check` before committing.

## Application architecture
## Application architecture
- Keep public menus and the labeled demonstration dashboard public; private restaurant reads and customer mutations use authenticated server functions and owner/self RLS, so demonstrations never expose private data.
- Compute order prices and enforce reward redemption atomically in PostgreSQL functions, so client edits and concurrent requests cannot bypass loyalty rules.
- Use the shared platform shell and semantic global design tokens across administration routes, so desktop and mobile presentation remain consistent.
- Schema changes are new files in `supabase/migrations/` (never edit an applied migration); regenerate `src/integrations/supabase/types.ts` with `bun run db:types` afterwards.

- Queue loyalty activity in database triggers and run due jobs hourly with deduplication and consent checks, so automation does not depend on open browser sessions.
- Read public restaurant details through the explicit single-restaurant RPC projection and QR table labels through their read-only RPC; full restaurant and QR records remain owner-only so customer menus never require broad table access.
