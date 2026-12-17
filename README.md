# ONE SCAN
 
QR-based restaurant menus, ordering, loyalty, referrals, campaigns, analytics and an AI menu assistant, for multiple restaurants.

**Stack:** React + TypeScript (TanStack Start, Vite, Tailwind) · Supabase (PostgreSQL, Auth, Storage, Edge Functions) · Google Gemini · no hosting-platform lock-in.

## Quick start
`./scripts/setup.sh <supabase-project-ref>` then `bun run smoke`. See **SETUP.md** (what to provide and where to get it), **DEPLOYMENT.md**, **TESTING.md**.

## What changed in this independent version
- Removed the Lovable packages, OAuth broker, preview auth storage, AI gateway, cron secret and error reporter; replaced `vite.config.ts` with a standard TanStack Start + Nitro config. Migrations moved from `drizzle/` to `supabase/migrations/` (original five are byte-identical).
- Google sign-in uses Supabase Auth directly.
- AI assistant: `supabase/functions/menu-assistant` calls Gemini server-side with real menu data and returns validated "add to cart" recommendations.
- Security: least-privilege grants, server-issued scan tokens + rate limits, order idempotency, server-side prices (already existed), AI quotas, assistant history writable only by the server.
- Menu photos can be uploaded from the product form (Supabase Storage).
- Messaging: no simulated delivery. In-app messages show "Delivered in-app"; Email/WhatsApp show "Not sent" until a real provider is enabled.
- `bun.lock` was pruned by hand (offline); run `bun install` once and commit the regenerated lockfile.
- The demo pizza photo was hosted by the previous platform and is not in the source; add `public/images/bella-pizza.jpg` or upload your own images.
