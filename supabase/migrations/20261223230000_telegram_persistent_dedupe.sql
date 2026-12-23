-- StampFlow Telegram persistent dedupe (2026-12-23): one alert per
-- signup, and signup+cafe in the normal flow = one message total.
-- admin_notifications rows (created by the signup/cafe triggers) gain a
-- claim timestamp; claiming is atomic, so duplicates across server
-- instances/restarts cannot double-send.
ALTER TABLE public.admin_notifications
  ADD COLUMN IF NOT EXISTS telegram_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS telegram_suppressed_at timestamptz;

-- Existing signups/cafes must never alert retroactively on next sign-in.
UPDATE public.admin_notifications
SET telegram_sent_at = created_at
WHERE telegram_sent_at IS NULL;

-- Claim one alert. Returns:
--   'claimed'    caller should send the Telegram message now
--   'already'    this event already alerted (or is not the caller's)
--   'suppressed' the user's other event (signup/cafe) alerted within
--                30 minutes, so this one stays silent (one total)
--   'missing'    no such notification row
CREATE OR REPLACE FUNCTION public.claim_telegram_alert(p_dedupe_key text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row public.admin_notifications%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.admin_notifications
  WHERE dedupe_key = p_dedupe_key FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  -- Only the account the event belongs to may claim its alert.
  IF v_row.actor_user_id IS DISTINCT FROM auth.uid() THEN RETURN 'already'; END IF;
  IF v_row.telegram_sent_at IS NOT NULL THEN RETURN 'already'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.admin_notifications other
    WHERE other.actor_user_id = v_row.actor_user_id
      AND other.id <> v_row.id
      AND other.kind <> v_row.kind
      AND other.telegram_sent_at IS NOT NULL
      AND other.telegram_suppressed_at IS NULL
      AND other.telegram_sent_at > now() - interval '30 minutes'
  ) THEN
    UPDATE public.admin_notifications
    SET telegram_sent_at = now(), telegram_suppressed_at = now()
    WHERE id = v_row.id;
    RETURN 'suppressed';
  END IF;
  UPDATE public.admin_notifications SET telegram_sent_at = now() WHERE id = v_row.id;
  RETURN 'claimed';
END $$;
REVOKE ALL ON FUNCTION public.claim_telegram_alert(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_telegram_alert(text) TO authenticated, service_role;

-- Release a claim when the Telegram send itself failed, so a later
-- sign-in/retry can alert. Suppressed rows stay suppressed.
CREATE OR REPLACE FUNCTION public.release_telegram_alert(p_dedupe_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.admin_notifications
  SET telegram_sent_at = NULL
  WHERE dedupe_key = p_dedupe_key
    AND actor_user_id = auth.uid()
    AND telegram_suppressed_at IS NULL;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.release_telegram_alert(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_telegram_alert(text) TO authenticated, service_role;
