-- StampFlow Email Support inbox (2026-12-23): messages are saved privately
-- in Supabase instead of sent via Resend, so no Resend API key is needed.
-- No public read: RLS on, no SELECT/INSERT/UPDATE/DELETE grants or policies
-- for anon/authenticated. Only the SECURITY DEFINER RPC below can insert,
-- after validating. Owner reads later via dashboard / service role.
CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  email text NOT NULL CHECK (char_length(trim(email)) BETWEEN 3 AND 255),
  cafe text NOT NULL DEFAULT '' CHECK (char_length(cafe) <= 100),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 10 AND 3000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','replied','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_messages_created_at_idx
  ON public.support_messages (created_at DESC);
CREATE INDEX IF NOT EXISTS support_messages_email_created_idx
  ON public.support_messages (lower(email), created_at DESC);

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.support_messages TO service_role;
-- Deliberately no RLS policies: anon/authenticated can neither read nor
-- write the table directly. service_role (owner dashboard) bypasses RLS.

CREATE OR REPLACE FUNCTION public.submit_support_message(
  p_name text, p_email text, p_cafe text, p_message text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name text := trim(coalesce(p_name, ''));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_cafe text := trim(coalesce(p_cafe, ''));
  v_message text := trim(coalesce(p_message, ''));
  v_recent integer;
BEGIN
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'Write your name';
  END IF;
  IF char_length(v_email) > 255
     OR v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Write a valid email';
  END IF;
  IF char_length(v_cafe) > 100 THEN
    RAISE EXCEPTION 'Cafe name is too long';
  END IF;
  IF char_length(v_message) < 10 OR char_length(v_message) > 3000 THEN
    RAISE EXCEPTION 'Write a message (10-3000 characters)';
  END IF;
  -- Rate limit: max 5 messages per email per hour (lock per email so
  -- parallel submits cannot race past the count).
  PERFORM pg_advisory_xact_lock(hashtext('support:' || v_email));
  SELECT count(*) INTO v_recent FROM public.support_messages
   WHERE lower(email) = v_email AND created_at > now() - interval '1 hour';
  IF v_recent >= 5 THEN
    RAISE EXCEPTION 'Too many messages, please wait';
  END IF;
  INSERT INTO public.support_messages (name, email, cafe, message)
  VALUES (v_name, v_email, v_cafe, v_message);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.submit_support_message(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_support_message(text, text, text, text)
  TO anon, authenticated, service_role;
