#!/usr/bin/env bash
# One-command guided setup.   Usage: ./scripts/setup.sh <supabase-project-ref>
# Needs: bun (or npm), and a Supabase account. Asks for the few values only you can provide.
set -euo pipefail
REF="${1:-}"; [ -n "$REF" ] || { echo "Usage: ./scripts/setup.sh <supabase-project-ref>   (the part before .supabase.co)"; exit 2; }
cd "$(dirname "$0")/.."

echo "1/6 Installing dependencies..."; (command -v bun >/dev/null && bun install) || npm install

echo "2/6 Creating .env..."
if [ ! -f .env ]; then
  read -r -p "Supabase publishable (anon) key: " PUB
  cat > .env <<ENV
VITE_SUPABASE_URL=https://$REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=$PUB
SUPABASE_URL=https://$REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=$PUB
ENV
else echo "   .env already exists, keeping it."; fi

echo "3/6 Creating Edge Function secrets..."
if [ ! -f supabase/functions/.env ]; then
  read -r -s -p "Gemini API key (https://aistudio.google.com/apikey): " GEM; echo
  read -r -p "Your site address (e.g. https://menu.example.com, or http://localhost:3000): " ORIGIN
  cat > supabase/functions/.env <<ENV
AI_PROVIDER=gemini
GEMINI_API_KEY=$GEM
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FALLBACK_MODELS=gemini-3.1-flash-lite
SCAN_TOKEN_SECRET=$(openssl rand -hex 32)
ALLOWED_ORIGINS=$ORIGIN,http://localhost:3000
ENV
fi

echo "4/6 Logging in to Supabase (a browser window may open)..."; npx supabase login
npx supabase link --project-ref "$REF"
echo "5/6 Applying database migrations..."; npx supabase db push
echo "6/6 Deploying functions..."
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy menu-assistant qr-scan message-dispatch --no-verify-jwt

echo; echo "Running the smoke test..."; node scripts/smoke-test.mjs || true
echo; echo "Next: finish Authentication settings (SETUP.md section 3), then 'bun run dev'."
