-- Incomplete registrations: Supabase Auth creates the auth.users row at
-- signUp() time, before the confirmation link is clicked. That row is
-- the account (re-signup/resend reuses it, no duplicate is created),
-- but abandoned unconfirmed rows accumulate forever. Clean up only
-- accounts that never confirmed, are older than 30 days, and own no
-- restaurant. Confirmed users and their data are never touched.
CREATE OR REPLACE FUNCTION public.cleanup_unconfirmed_signups()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  removed integer;
BEGIN
  DELETE FROM auth.users u
  WHERE u.email_confirmed_at IS NULL
    AND u.created_at < now() - interval '30 days'
    AND NOT EXISTS (
      SELECT 1 FROM public.restaurants r WHERE r.owner_id = u.id
    );
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_unconfirmed_signups() FROM PUBLIC, anon, authenticated;

-- Daily at 03:23 UTC when pg_cron is available (enabled in an earlier
-- migration); harmless no-op otherwise.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job
      WHERE jobname = 'stampflow-cleanup-unconfirmed';
    PERFORM cron.schedule(
      'stampflow-cleanup-unconfirmed',
      '23 3 * * *',
      'SELECT public.cleanup_unconfirmed_signups();'
    );
  END IF;
END;
$$;
