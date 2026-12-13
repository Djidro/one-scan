# ONE SCAN — testing

## Commands
| Purpose | Command |
|---|---|
| Lovable-reference guard | `bun run check:lovable` |
| TypeScript | `bun run typecheck` |
| Lint | `bun run lint` (existing files are densely formatted; run `bun run format` once if Prettier complains) |
| Unit tests | `bun run test` (Edge Function logic, loyalty, routing; live-backend tests skip without env) |
| Production build | `bun run build` |
| Database tests (pgTAP) | `bun run db:start` then `bun run db:test` |
| DB lint | `bun run db:lint` |
| Everything | `bun run check` |

## Quickest check
`bun run smoke` — 11 plain-language checks against your deployed Supabase (migrations, guest access blocked, scan tokens, functions deployed, CORS). Its logic was validated against a mock server only; it has not been run against a real project.

## What the automated tests cover
- `edge-scan-token`: signature, tamper, expiry, restaurant binding, short-secret refusal, IP hashing.
- `edge-assistant`: prompt rules, hallucinated/unavailable product filtering, quantity clamping, Arabic text, request validation, CORS.
- `edge-gemini`: key only in header, model fallback on 429/404, no fallback on auth errors, schema retry, blocked/empty answers.
- `supabase/tests/security.test.sql`: anon cannot read restaurants or call `record_qr_scan`; owner A cannot touch restaurant B; client prices ignored; idempotent orders; cross-restaurant ordering blocked.
- `public-access.test.ts`: live read-only checks against `VITE_SUPABASE_URL` (skipped when unset).

## Manual acceptance checklist (after deploying)
1. Sign up with email; confirm; sign in. Sign in with Google.
2. Open `/restaurant/<slug>?qr=<qr id>`; table label appears; Dashboard scan count rises once per hour per device.
3. Add items, place an order, double-tap Confirm: one order only.
4. Ask the assistant in English and Arabic; use an add-to-cart chip; ask about a dish that does not exist.
5. Register as a customer; check welcome reward; redeem it once (second attempt fails).
6. Create a campaign on Email/WhatsApp: jobs show **Not sent**; Internal shows **Delivered in-app**.

## Results of the authoring session (honest status)
Sandbox had **no network**, so dependencies could not be installed.
- RAN, passed: Lovable-reference guard; esbuild syntax parse of every `.ts/.tsx/.mjs`; strict `tsc` (TS 6.0.3, repo strictness flags) on the new shared Edge Function modules and tests; 16 unit tests executed under a minimal Vitest-compatible shim; static check that all 12 `GRANT EXECUTE` signatures match function definitions; migrations 0000-0004 verified byte-identical to originals.
- NOT RUN: `bun install`, full project `tsc`, ESLint, Vitest proper, `vite build`, any PostgreSQL migration or pgTAP test, Edge Function runtime, live Gemini/Google OAuth/Supabase calls.
