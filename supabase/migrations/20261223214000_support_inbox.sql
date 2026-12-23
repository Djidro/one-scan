-- StampFlow support inbox (2026-12-23): Email Support messages already
-- saved in support_messages (no public read/write). These RPCs let ONLY
-- the platform owner (is_platform_admin: confirmed email + JWT claim)
-- read them in Platform Alerts and mark read/replied.
CREATE OR REPLACE FUNCTION public.get_support_inbox()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not available for this account.';
  END IF;
  RETURN jsonb_build_object(
    'unread', (SELECT count(*) FROM public.support_messages WHERE status = 'new'),
    'messages', coalesce((
      SELECT jsonb_agg(row_to_json(m) ORDER BY m.created_at DESC)
      FROM (SELECT id, name, email, cafe, message, status, created_at
            FROM public.support_messages
            ORDER BY created_at DESC LIMIT 200) m), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_support_inbox() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_support_inbox() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_support_message_status(p_id uuid, p_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_updated integer;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not available for this account.';
  END IF;
  IF p_status NOT IN ('new','read','replied','closed') THEN
    RAISE EXCEPTION 'Invalid status.';
  END IF;
  UPDATE public.support_messages SET status = p_status WHERE id = p_id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.set_support_message_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_support_message_status(uuid, text)
  TO authenticated, service_role;
