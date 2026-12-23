-- StampFlow platform owner alerts (2026-12-23): Djidro must know when
-- someone signs up or creates a cafe. Triggers record a notification;
-- only the platform owner account (confirmed email) can read them.
CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('signup','cafe_created')),
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  actor_user_id uuid,
  actor_email text NOT NULL DEFAULT '',
  restaurant_id uuid REFERENCES public.restaurants(id) ON DELETE SET NULL,
  restaurant_name text,
  dedupe_key text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS admin_notifications_created_idx
  ON public.admin_notifications (created_at DESC);
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_notifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_notifications TO service_role;
-- No RLS policies: nobody reads/writes directly. Only the SECURITY
-- DEFINER RPCs below, after the platform-owner check.

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = auth.uid()
      AND lower(u.email) = 'nadjibharera@gmail.com'
      AND u.email_confirmed_at IS NOT NULL
      AND lower(coalesce(auth.jwt() ->> 'email','')) = 'nadjibharera@gmail.com'
  );
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.notify_admin_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.admin_notifications
    (kind, title, detail, actor_user_id, actor_email, dedupe_key, created_at)
  VALUES ('signup', 'New StampFlow signup',
          'New account: ' || coalesce(NEW.email,''),
          NEW.id, coalesce(NEW.email,''), 'signup:' || NEW.id::text, NEW.created_at)
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS on_auth_user_created_admin_alert ON auth.users;
CREATE TRIGGER on_auth_user_created_admin_alert
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_signup();

CREATE OR REPLACE FUNCTION public.notify_admin_cafe_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email text;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = NEW.owner_id;
  INSERT INTO public.admin_notifications
    (kind, title, detail, actor_user_id, actor_email, restaurant_id, restaurant_name, dedupe_key, created_at)
  VALUES ('cafe_created', 'New café created: ' || NEW.name,
          'Owner: ' || coalesce(v_email,'unknown'),
          NEW.owner_id, coalesce(v_email,''), NEW.id, NEW.name,
          'cafe:' || NEW.id::text, NEW.created_at)
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS on_restaurant_created_admin_alert ON public.restaurants;
CREATE TRIGGER on_restaurant_created_admin_alert
  AFTER INSERT ON public.restaurants
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_cafe_created();

-- Backfill so existing signups/cafes are visible too (marked read for
-- signups older than today is unnecessary; dedupe keeps it idempotent).
INSERT INTO public.admin_notifications
  (kind, title, detail, actor_user_id, actor_email, dedupe_key, created_at)
SELECT 'signup', 'New StampFlow signup', 'New account: ' || coalesce(u.email,''),
       u.id, coalesce(u.email,''), 'signup:' || u.id::text, u.created_at
FROM auth.users u
ON CONFLICT (dedupe_key) DO NOTHING;
INSERT INTO public.admin_notifications
  (kind, title, detail, actor_user_id, actor_email, restaurant_id, restaurant_name, dedupe_key, created_at)
SELECT 'cafe_created', 'New café created: ' || r.name,
       'Owner: ' || coalesce(u.email,'unknown'),
       r.owner_id, coalesce(u.email,''), r.id, r.name,
       'cafe:' || r.id::text, r.created_at
FROM public.restaurants r
LEFT JOIN auth.users u ON u.id = r.owner_id
ON CONFLICT (dedupe_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_admin_alerts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not available for this account.';
  END IF;
  RETURN jsonb_build_object(
    'unread', (SELECT count(*) FROM public.admin_notifications WHERE read_at IS NULL),
    'notifications', coalesce((
      SELECT jsonb_agg(row_to_json(n) ORDER BY n.created_at DESC)
      FROM (SELECT id, kind, title, detail, actor_email, restaurant_id,
                   restaurant_name, created_at, read_at
            FROM public.admin_notifications
            ORDER BY created_at DESC LIMIT 200) n), '[]'::jsonb),
    'cafes', coalesce((
      SELECT jsonb_agg(row_to_json(c) ORDER BY c.created_at DESC)
      FROM (SELECT r.id, r.name, r.slug, r.currency, r.created_at,
                   coalesce(u.email,'') AS owner_email
            FROM public.restaurants r
            LEFT JOIN auth.users u ON u.id = r.owner_id
            ORDER BY r.created_at DESC LIMIT 500) c), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.get_admin_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_alerts() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mark_admin_alerts_read()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not available for this account.';
  END IF;
  UPDATE public.admin_notifications SET read_at = now() WHERE read_at IS NULL;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.mark_admin_alerts_read() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_admin_alerts_read() TO authenticated, service_role;
