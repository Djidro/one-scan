# ONE SCAN delivery checklist

- [x] Independent of any hosting-platform services (standard Vite/Nitro build, Supabase backend)
- [x] Supabase migrations in `supabase/migrations/` (original 0000-0004 unchanged, plus least-privilege, idempotency, quotas, honest messaging, storage)
- [x] Gemini menu assistant in a Supabase Edge Function, provider-configurable
- [x] Server-issued scan tokens + per-IP new-session limit; `record_qr_scan` no longer callable by browsers
- [x] Duplicate order protection (request key + 20 s identical-cart guard)
- [x] Email/WhatsApp reported as "Not sent" while disabled; no simulated delivery
- [ ] Apply migrations and deploy functions to the real Supabase project, then run SETUP.md checks
- [ ] Run `bun install`, `bun run check` and the pgTAP suite in a networked environment
- [ ] Custom SMTP for Supabase Auth emails (the built-in mailer is not for production)
- [ ] Real WhatsApp Business / email provider integration and delivery verification
- [ ] Re-add demo photo at `public/images/bella-pizza.jpg` (optional)
- [x] Menu photo upload in the product form (uses the `menu-images` bucket; untested in a browser)
- [ ] Signed-in browser walkthrough, load test and external security review before launch
