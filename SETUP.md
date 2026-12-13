# ONE SCAN — setup with your own Supabase project

Architecture: React/TanStack Start frontend → Supabase (Postgres, Auth, Storage, Edge Functions) → Google Gemini (only from Edge Functions).

## Easiest path (recommended)
After creating a Supabase project and getting a Gemini key (table below), run **one command**:
```bash
./scripts/setup.sh <your-project-ref>
```
It installs dependencies, writes `.env`, generates the scan secret, applies migrations, deploys the functions and runs the smoke test. Then do section 3 (Authentication) by hand in the dashboard and run `bun run dev`.
At any time, `bun run smoke` checks your deployed backend and explains each failure in plain words.

## 0. What I need from you (nothing is connected until you do this)
| Item | Where to get it | Where it goes |
|---|---|---|
| Supabase **Project URL** and **publishable (anon) key** | Dashboard → Project Settings → API | `.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` |
| Supabase **project ref** | Dashboard URL `…/project/<ref>` | `npx supabase link --project-ref <ref>` |
| **Gemini API key** | https://aistudio.google.com/apikey | Edge secret `GEMINI_API_KEY` |
| **Scan token secret** | run `openssl rand -hex 32` | Edge secret `SCAN_TOKEN_SECRET` |
| **Google OAuth client** (optional, for Google sign-in) | Google Cloud Console → APIs & Services → Credentials → OAuth client (Web) | Supabase Dashboard → Authentication → Providers → Google |
| **SMTP provider** (needed for real signup/reset emails) | Resend, Postmark, SES, etc. | Dashboard → Authentication → SMTP Settings |
| WhatsApp Business / email marketing provider (later) | Meta Business / your ESP | Not needed now; automation stays disabled |

Never paste the service-role key into `.env` files that start with `VITE_` or into the frontend.

## 1. Install
```bash
bun install        # regenerates bun.lock (the committed one was pruned by hand, see README)
cp .env.example .env   # fill in the Supabase values
```

## 2. Database
Use an **empty** Supabase project (or a branch). Migrations create tables named `profiles`, `restaurants`, `orders`, … in `public` and a demo restaurant `bella-casa`.
```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push          # applies all 10 migrations in order
```
If migration `20261207111924` fails on `pg_cron`, enable **pg_cron** under Database → Extensions and run `db push` again.
Verify: Dashboard → Database → Tables shows RLS enabled on every table; `select * from cron.job;` lists `one-scan-purge-counters` and the hourly loyalty job.

## 3. Authentication (Dashboard → Authentication)
- URL Configuration → **Site URL** = your deployed origin; **Redirect URLs** add `https://YOUR_DOMAIN/auth`, `https://YOUR_DOMAIN/reset-password` and the localhost equivalents.
- Providers → **Email**: keep "Confirm email" on (the app expects it). Providers → **Google**: paste client id/secret; in Google Cloud add the callback `https://<ref>.supabase.co/auth/v1/callback`.
- SMTP Settings: configure a custom SMTP. Supabase's built-in mailer is for testing only (very low limits, restricted recipients).

## 4. Edge Functions and secrets
```bash
cp supabase/functions/.env.example supabase/functions/.env   # fill GEMINI_API_KEY, SCAN_TOKEN_SECRET, ALLOWED_ORIGINS
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy menu-assistant qr-scan message-dispatch --no-verify-jwt
```
(`verify_jwt = false` is set in `config.toml`; each function verifies the caller itself.)
Deploy functions **before** the frontend: browsers can no longer call `record_qr_scan` directly.

## 5. Run / deploy the web app
```bash
bun run dev     # http://localhost:3000 (or the port Vite prints)
```
Production: see DEPLOYMENT.md.

## 6. Gemini notes
Default model `gemini-3.5-flash-lite` (fallback `gemini-3.1-flash-lite`), both listed by Google as free-tier eligible at the time of writing; change with `GEMINI_MODEL` / `GEMINI_FALLBACK_MODELS` without code changes. **Free-tier prompts may be used by Google to improve its products** — customer questions and menu data are sent to Google. Use a paid-tier key before real customers use it. Free-tier limits are shared by all your restaurants; `AI_GLOBAL_DAILY_LIMIT` / `AI_RESTAURANT_DAILY_LIMIT` cap usage (the assistant answers "busy" instead of failing).
Switching provider later: implement `AIProvider` (`supabase/functions/_shared/ai/provider.ts`) and add a `case` in `registry.ts`, then set `AI_PROVIDER`.

## 7. WhatsApp and email
- Manual WhatsApp/share links in the app are unchanged.
- Automated Email/WhatsApp: **disabled**. Jobs show "Not sent". `message-dispatch` only runs with `DISPATCH_SECRET`, `app_settings.whatsapp_automation_enabled = true` and Meta credentials plus an approved template; its WhatsApp adapter is **untested**. There is no email adapter yet.

## 8. Moving from the old hosted database
Migrations do not copy data. To keep existing restaurants/orders, export from the old database and import into yours; auth users cannot be moved without their password hashes (users would reset passwords).

## Status of the `one-scan-v2` Supabase project (ref `gveqrihcucbyrdgkwsix`)
Done and verified live: 11 migrations applied, `menu-assistant` / `qr-scan` / `message-dispatch` deployed, `.env` pre-filled with the publishable key, scan-token secret generated inside the database (Supabase Vault), live scan test passed (token issued, forged token rejected, replay not double-counted).

Remaining (cannot be done from code):
1. **Gemini key** (assistant stays "not set up yet" until then). Either add secret `GEMINI_API_KEY` in Project Settings -> Edge Functions -> Secrets, or run once in the SQL editor: `select vault.create_secret('YOUR_KEY', 'gemini_api_key');`
2. **Authentication** (Dashboard -> Authentication): for quick testing, Providers -> Email -> turn off "Confirm email" (the built-in mailer is heavily limited). Before launch: set Site URL / Redirect URLs, custom SMTP, optional Google provider (section 3).
3. **Run the website** on your computer or a host (`bun install`, `bun run dev`).
