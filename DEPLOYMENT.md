# Deployment

The build is a standard TanStack Start + Nitro app. Default output is a Node server (`.output/server/index.mjs`).

## Docker / any VPS or container platform
```bash
docker build --build-arg VITE_SUPABASE_URL=https://<ref>.supabase.co \
             --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key> -t one-scan .
docker run -p 3000:3000 -e SUPABASE_URL=https://<ref>.supabase.co -e SUPABASE_PUBLISHABLE_KEY=<publishable key> one-scan
```
`VITE_*` values are compiled into the browser bundle at build time; `SUPABASE_*` are read at runtime by server functions. Put HTTPS and compression in front (Caddy, nginx, a cloud load balancer).

## Vercel / Netlify / Cloudflare
Set the Nitro preset at build time, e.g. `NITRO_PRESET=vercel bun run build`, and provide the same four environment variables in the host's dashboard. Only the default Node target is described by the project; other presets are standard Nitro behaviour but untested here.

## After deploying
1. Add the production origin to Supabase Auth Site URL / Redirect URLs and to `ALLOWED_ORIGINS` (`supabase secrets set ALLOWED_ORIGINS=...`).
2. Run the manual checklist in TESTING.md.
