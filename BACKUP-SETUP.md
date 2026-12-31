# Automatic weekly backup: setup, live test, limits

## Mechanism
Vercel Cron calls `/api/cron/backup` daily. The route writes at most one gzipped JSON per café per ISO week (UTC) to the private `cafe-backups` bucket and keeps the newest 4. Daily calls mean a failed or deferred café is retried the next day. It uses only what you already have: Vercel Cron, Supabase Storage, no new package, no paid add-on.

## Already there / added
- Already there: manual JSON/CSV downloads (capped), service-role client, Telegram alerts. These are unchanged.
- Added: uncapped scheduled export (same JSON shape, `version: 1`), private bucket, `backup_runs` log, owner list/download UI, retention, tests.

## Apply
1. `git apply stampflow-backup.patch`. If you already have `vercel.json`, the patch will refuse: add the `crons` entry to your file, then run `git apply --exclude=vercel.json stampflow-backup.patch`.
2. `npm install`, then `npm run build` (this regenerates `routeTree.gen.ts`; commit it if you track it), then `npm run check`.

## Dashboard steps, in order
1. Supabase → SQL Editor: run `supabase/migrations/20261231130000_auto_backups.sql` (or `npm run db:push`). Do this before deploying.
2. Supabase → Storage: check that `cafe-backups` exists and is **Private**.
3. Vercel → Project → Settings → Environment Variables, Production:
   - `CRON_SECRET`: new, a random string of 32+ characters from your password manager.
   - `SUPABASE_SERVICE_ROLE_KEY`: check it exists. If not, copy it from Supabase → Project Settings → API Keys. Never prefix it with `VITE_`.
   - `SUPABASE_URL` or `VITE_SUPABASE_URL`: should already exist.
   - Optional, for failure alerts: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
4. Deploy to production (redeploy if you added variables after the last deploy).
5. Vercel → Project → Settings → Cron Jobs: `/api/cron/backup` must be listed.

## Live test
1. Cron Jobs → **Run** on `/api/cron/backup`, then open its logs. Expect `created` = number of cafés and `failed: []`.
2. Sign in as owner → Settings → Free backup. A dated button appears; download it.
3. Compare the `orders` array length with `select count(*) from orders where restaurant_id = '<id>';`. A café with more than 1,000 orders proves the cap is gone.
4. Sign in as a waiter, then as another owner: neither sees the first café's backups. Signed out, `/api/cron/backup` returns 401. The public URL form of a file (`.../storage/v1/object/public/cafe-backups/...`) must fail.
5. Supabase → Storage → Policies: confirm no other policy on `storage.objects` applies to all buckets.
6. Run again: expect `created: 0`, everything `skipped`, same files.
7. Pruning: download this week's file from the Storage dashboard and upload copies into the same café folder as `2026-W01.json.gz` to `2026-W04.json.gz`. Run again: `W01` is deleted and 4 files remain. Then delete the other copies.
8. Failures: `select * from backup_runs where status = 'failed';`

## Limits
- **Vercel Hobby is for non-commercial use only** under Vercel's terms. Once StampFlow serves paying cafés you should be on Pro, whatever you do about backups.
- Cron on Hobby runs once a day, at some point within the scheduled hour, on the production deployment only.
- Storage: free tier 1 GB, shared with menu images. Cap is 10 MB compressed per file, 40 MB per café, so about 25 cafés in the worst case (real files should be far smaller). Watch Supabase → Usage.
- Max café size: the 10 MB cap, roughly tens of thousands of orders (an estimate, not load-tested). Over it, the backup is recorded as failed and never truncated. Very large cafés could also hit function memory or time limits.
- Each run starts no new café after 45 s; the rest follow on later days. If one run is killed midway it may leave no failure record; the dashboard warns when the last backup is over 8 days old, and Vercel logs show the error.
- The export is not a single database snapshot: orders changing during the run may be in their old or new state.
- Not included (same as the manual JSON): customers, rewards, staff, campaigns, menu image files. This is not a full database backup.
- A paused Supabase project stops backups and downloads until you restore it. Do not count on the cron to prevent pausing.
- Backups live in the same Supabase project as the data. Losing the project loses both, so download a copy now and then.
- Deleting a café removes owner access but leaves its files in Storage (only retention deletes files). Remove that folder by hand if wanted.
- **Restore is manual. Import is not implemented.**
