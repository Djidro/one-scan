-- StampFlow waiter PIN device access (Djidro, 2026-12-23).
-- One owner email per cafe. Waiter creates nothing: no email, no account.
-- Owner creates waiter name + PIN and a 20-minute one-use device link.
-- Waiter opens link, enters PIN only, gets a long-lived (180d) device
-- session scoped to that one cafe as waiter. Owner can revoke the device
-- or remove the waiter at any time. PINs are bcrypt-hashed in the DB
-- (pgcrypto); link/session tokens are stored only as SHA-256 hashes.
-- Device RPCs are SECURITY DEFINER and validate the session hash on every
-- call; the new tables have RLS on and no direct anon/authenticated grants.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Waiter identity without email.
ALTER TABLE public.restaurant_staff
  ALTER COLUMN email DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS display_name text CHECK (display_name IS NULL OR length(trim(display_name)) BETWEEN 1 AND 100),
  ADD COLUMN IF NOT EXISTS pin_hash text,
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
-- Legacy email waiters keep working; new PIN waiters have no email.
ALTER TABLE public.restaurant_staff DROP CONSTRAINT IF EXISTS restaurant_staff_email_check;
ALTER TABLE public.restaurant_staff ADD CONSTRAINT restaurant_staff_identity_check
  CHECK (email IS NOT NULL OR (display_name IS NOT NULL AND pin_hash IS NOT NULL));

-- Shifts/orders/refunds attribution for device waiters (no auth user).
ALTER TABLE public.shifts
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS staff_id uuid REFERENCES public.restaurant_staff(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS shifts_one_open_staff_idx
  ON public.shifts(restaurant_id, staff_id) WHERE status = 'open' AND staff_id IS NOT NULL;
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS created_by_staff_id uuid REFERENCES public.restaurant_staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_by_staff_id uuid REFERENCES public.restaurant_staff(id) ON DELETE SET NULL;
ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS created_by_staff_id uuid REFERENCES public.restaurant_staff(id) ON DELETE SET NULL;

CREATE TABLE public.waiter_device_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.restaurant_staff(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.waiter_device_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.restaurant_staff(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  device_label text NOT NULL DEFAULT '' CHECK (length(device_label) <= 100),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX waiter_device_sessions_staff_idx ON public.waiter_device_sessions(staff_id, created_at DESC);
CREATE INDEX waiter_device_links_staff_idx ON public.waiter_device_links(staff_id, created_at DESC);
ALTER TABLE public.waiter_device_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiter_device_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.waiter_device_links, public.waiter_device_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.waiter_device_links, public.waiter_device_sessions TO service_role;
-- No policies: only SECURITY DEFINER RPCs below touch these tables.

-- Validate a device session hash; returns staff row or raises.
CREATE OR REPLACE FUNCTION public.waiter_device_staff(session_hash text)
RETURNS public.restaurant_staff
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; sess public.waiter_device_sessions;
BEGIN
  IF session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Waiter session not valid. Ask the owner for a new link.';
  END IF;
  SELECT * INTO sess FROM public.waiter_device_sessions WHERE token_hash = session_hash;
  IF NOT FOUND OR sess.revoked_at IS NOT NULL OR sess.expires_at <= now() THEN
    RAISE EXCEPTION 'Waiter session ended. Ask the owner for a new link.';
  END IF;
  SELECT * INTO s FROM public.restaurant_staff WHERE id = sess.staff_id;
  IF NOT FOUND OR NOT s.active OR s.restaurant_id <> sess.restaurant_id THEN
    RAISE EXCEPTION 'Waiter access removed. Ask the owner.';
  END IF;
  UPDATE public.waiter_device_sessions SET last_seen_at = now()
   WHERE id = sess.id AND last_seen_at < now() - interval '5 minutes';
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.waiter_device_staff(text) FROM PUBLIC, anon, authenticated;

-- Owner creates waiter (name + PIN) and a 20-minute one-use device link.
CREATE OR REPLACE FUNCTION public.create_waiter_pin_link(
  rid uuid, waiter_name text, waiter_pin text, link_token_hash text
) RETURNS TABLE(staff_id uuid, link_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE sid uuid; lid uuid; exp timestamptz := now() + interval '20 minutes';
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_owner(rid) THEN
    RAISE EXCEPTION 'Only the owner can add waiters';
  END IF;
  IF waiter_name IS NULL OR length(trim(waiter_name)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Enter the waiter name';
  END IF;
  IF waiter_pin IS NULL OR waiter_pin !~ '^[0-9]{4,8}$' THEN
    RAISE EXCEPTION 'PIN must be 4-8 numbers';
  END IF;
  IF link_token_hash IS NULL OR link_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid link';
  END IF;
  INSERT INTO public.restaurant_staff(restaurant_id, email, display_name, pin_hash, role, invited_by)
  VALUES (rid, NULL, trim(waiter_name), extensions.crypt(waiter_pin, extensions.gen_salt('bf', 10)), 'waiter', auth.uid())
  RETURNING id INTO sid;
  INSERT INTO public.waiter_device_links(restaurant_id, staff_id, token_hash, expires_at, created_by)
  VALUES (rid, sid, link_token_hash, exp, auth.uid()) RETURNING id INTO lid;
  RETURN QUERY SELECT sid, lid, exp;
END $$;
REVOKE ALL ON FUNCTION public.create_waiter_pin_link(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_waiter_pin_link(uuid, text, text, text) TO authenticated;

-- Owner re-issues a link for an existing PIN waiter (new device), optionally
-- resetting the PIN. Old unused links for that waiter die.
CREATE OR REPLACE FUNCTION public.reissue_waiter_pin_link(
  sid uuid, waiter_pin text, link_token_hash text
) RETURNS TABLE(link_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE s public.restaurant_staff; lid uuid; exp timestamptz := now() + interval '20 minutes';
BEGIN
  SELECT * INTO s FROM public.restaurant_staff WHERE id = sid;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_restaurant_owner(s.restaurant_id) THEN
    RAISE EXCEPTION 'Only the owner can do this';
  END IF;
  IF link_token_hash IS NULL OR link_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid link';
  END IF;
  IF waiter_pin IS NOT NULL AND waiter_pin <> '' THEN
    IF waiter_pin !~ '^[0-9]{4,8}$' THEN RAISE EXCEPTION 'PIN must be 4-8 numbers'; END IF;
    UPDATE public.restaurant_staff
       SET pin_hash = extensions.crypt(waiter_pin, extensions.gen_salt('bf', 10)),
           active = true, updated_at = now()
     WHERE id = sid;
  ELSIF s.pin_hash IS NULL THEN
    RAISE EXCEPTION 'Set a PIN for this waiter first';
  ELSE
    UPDATE public.restaurant_staff SET active = true, updated_at = now() WHERE id = sid;
  END IF;
  UPDATE public.waiter_device_links SET revoked_at = now()
   WHERE staff_id = sid AND used_at IS NULL AND revoked_at IS NULL;
  INSERT INTO public.waiter_device_links(restaurant_id, staff_id, token_hash, expires_at, created_by)
  VALUES (s.restaurant_id, sid, link_token_hash, exp, auth.uid()) RETURNING id INTO lid;
  RETURN QUERY SELECT lid, exp;
END $$;
REVOKE ALL ON FUNCTION public.reissue_waiter_pin_link(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_waiter_pin_link(uuid, text, text) TO authenticated;

-- Waiter opens link, enters PIN only. One use, 20 minutes, 5 wrong PINs kill it.
CREATE OR REPLACE FUNCTION public.redeem_waiter_pin_link(
  link_token_hash text, waiter_pin text, session_token_hash text, device_label text DEFAULT ''
) RETURNS TABLE(restaurant_id uuid, restaurant_name text, waiter_name text, session_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE link public.waiter_device_links; s public.restaurant_staff; exp timestamptz := now() + interval '180 days';
BEGIN
  IF link_token_hash IS NULL OR link_token_hash !~ '^[0-9a-f]{64}$'
     OR session_token_hash IS NULL OR session_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'This link is not valid. Ask the owner for a new link.';
  END IF;
  SELECT * INTO link FROM public.waiter_device_links WHERE token_hash = link_token_hash FOR UPDATE;
  IF NOT FOUND OR link.used_at IS NOT NULL OR link.revoked_at IS NOT NULL OR link.expires_at <= now() THEN
    RAISE EXCEPTION 'This link expired or was already used. Ask the owner for a new link.';
  END IF;
  SELECT * INTO s FROM public.restaurant_staff WHERE id = link.staff_id;
  IF NOT FOUND OR NOT s.active OR s.pin_hash IS NULL THEN
    RAISE EXCEPTION 'Waiter access removed. Ask the owner.';
  END IF;
  IF waiter_pin IS NULL OR extensions.crypt(waiter_pin, s.pin_hash) <> s.pin_hash THEN
    UPDATE public.waiter_device_links
       SET attempts = attempts + 1,
           revoked_at = CASE WHEN attempts + 1 >= 5 THEN now() ELSE revoked_at END
     WHERE id = link.id;
    RAISE EXCEPTION 'Wrong PIN';
  END IF;
  UPDATE public.waiter_device_links SET used_at = now() WHERE id = link.id;
  INSERT INTO public.waiter_device_sessions(restaurant_id, staff_id, token_hash, device_label, expires_at)
  VALUES (link.restaurant_id, s.id, session_token_hash, left(coalesce(device_label, ''), 100), exp);
  RETURN QUERY SELECT r.id, r.name, coalesce(s.display_name, 'Waiter'), exp
    FROM public.restaurants r WHERE r.id = link.restaurant_id;
END $$;
REVOKE ALL ON FUNCTION public.redeem_waiter_pin_link(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_waiter_pin_link(text, text, text, text) TO anon, authenticated;

-- Owner: list waiter devices/links (no hashes), revoke device, remove waiter.
CREATE OR REPLACE FUNCTION public.owner_waiter_devices(rid uuid)
RETURNS TABLE(id uuid, staff_id uuid, kind text, device_label text, created_at timestamptz,
              expires_at timestamptz, revoked_at timestamptz, used_at timestamptz, last_seen_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_owner(rid) THEN
    RAISE EXCEPTION 'Only the owner can see waiter devices';
  END IF;
  RETURN QUERY
    SELECT d.id, d.staff_id, 'device', d.device_label, d.created_at, d.expires_at, d.revoked_at, NULL::timestamptz, d.last_seen_at
      FROM public.waiter_device_sessions d WHERE d.restaurant_id = rid
    UNION ALL
    SELECT l.id, l.staff_id, 'link', '', l.created_at, l.expires_at, l.revoked_at, l.used_at, NULL::timestamptz
      FROM public.waiter_device_links l WHERE l.restaurant_id = rid
    ORDER BY created_at DESC LIMIT 200;
END $$;
REVOKE ALL ON FUNCTION public.owner_waiter_devices(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_waiter_devices(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_waiter_device(device_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid;
BEGIN
  SELECT restaurant_id INTO rid FROM public.waiter_device_sessions WHERE id = device_id;
  IF rid IS NULL THEN
    SELECT restaurant_id INTO rid FROM public.waiter_device_links WHERE id = device_id;
    IF rid IS NULL OR auth.uid() IS NULL OR NOT public.is_restaurant_owner(rid) THEN
      RAISE EXCEPTION 'Not allowed';
    END IF;
    UPDATE public.waiter_device_links SET revoked_at = coalesce(revoked_at, now()) WHERE id = device_id;
    RETURN;
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_restaurant_owner(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  UPDATE public.waiter_device_sessions SET revoked_at = coalesce(revoked_at, now()) WHERE id = device_id;
END $$;
REVOKE ALL ON FUNCTION public.revoke_waiter_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_waiter_device(uuid) TO authenticated;

-- Removing a waiter kills every device session and link immediately.
CREATE OR REPLACE FUNCTION public.remove_waiter(sid uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff;
BEGIN
  SELECT * INTO s FROM public.restaurant_staff WHERE id = sid;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_restaurant_owner(s.restaurant_id) THEN
    RAISE EXCEPTION 'Only the owner can remove waiters';
  END IF;
  UPDATE public.waiter_device_sessions SET revoked_at = coalesce(revoked_at, now()) WHERE staff_id = sid;
  UPDATE public.waiter_device_links SET revoked_at = coalesce(revoked_at, now()) WHERE staff_id = sid;
  DELETE FROM public.restaurant_staff WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.remove_waiter(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_waiter(uuid) TO authenticated;

-- Waiter workspace: same shape the UI uses, waiter-scoped rows only.
CREATE OR REPLACE FUNCTION public.waiter_workspace(session_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; r public.restaurants;
BEGIN
  s := public.waiter_device_staff(session_hash);
  SELECT * INTO r FROM public.restaurants WHERE id = s.restaurant_id;
  RETURN jsonb_build_object(
    'restaurants', jsonb_build_array(to_jsonb(r)),
    'restaurant', to_jsonb(r),
    'role', 'waiter',
    'waiter', jsonb_build_object('id', s.id, 'name', coalesce(s.display_name, 'Waiter')),
    'customers', '[]'::jsonb,
    'orders', coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.created_at DESC) FROM (SELECT * FROM public.orders WHERE restaurant_id = s.restaurant_id ORDER BY created_at DESC LIMIT 1000) o), '[]'::jsonb),
    'rewards', '[]'::jsonb, 'qr', '[]'::jsonb, 'campaigns', '[]'::jsonb,
    'workflows', '[]'::jsonb, 'feedback', '[]'::jsonb, 'logs', '[]'::jsonb,
    'products', coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM public.menu_products p WHERE p.restaurant_id = s.restaurant_id), '[]'::jsonb),
    'staff', jsonb_build_array(jsonb_build_object('id', s.id, 'restaurant_id', s.restaurant_id,
      'email', s.email, 'display_name', s.display_name, 'user_id', s.user_id, 'role', s.role,
      'active', s.active, 'created_at', s.created_at, 'updated_at', s.updated_at)),
    'shifts', coalesce((SELECT jsonb_agg(to_jsonb(sh) ORDER BY sh.opened_at DESC) FROM (SELECT * FROM public.shifts WHERE restaurant_id = s.restaurant_id AND staff_id = s.id ORDER BY opened_at DESC LIMIT 200) sh), '[]'::jsonb),
    'refunds', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.created_at DESC) FROM (SELECT * FROM public.refunds WHERE restaurant_id = s.restaurant_id ORDER BY created_at DESC LIMIT 1000) f), '[]'::jsonb),
    'inviteLinks', '[]'::jsonb, 'waiterDevices', '[]'::jsonb,
    'referrals', '[]'::jsonb, 'conversions', '[]'::jsonb, 'jobs', '[]'::jsonb,
    'scans', '[]'::jsonb, 'audit', '[]'::jsonb
  );
END $$;
REVOKE ALL ON FUNCTION public.waiter_workspace(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_workspace(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_logout(session_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.waiter_device_sessions SET revoked_at = coalesce(revoked_at, now())
   WHERE token_hash = session_hash;
END $$;
REVOKE ALL ON FUNCTION public.waiter_logout(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_logout(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_open_shift(session_hash text, opening numeric DEFAULT 0)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; sid uuid;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF opening IS NULL OR opening < 0 OR opening > 1000000 THEN RAISE EXCEPTION 'Invalid opening cash'; END IF;
  INSERT INTO public.shifts(restaurant_id, user_id, staff_id, opening_cash)
  VALUES (s.restaurant_id, NULL, s.id, opening) RETURNING id INTO sid;
  RETURN sid;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'You already have an open shift. Close it first.';
END $$;
REVOKE ALL ON FUNCTION public.waiter_open_shift(text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_open_shift(text, numeric) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_close_shift(session_hash text, sid uuid, closing numeric, shift_notes text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; sh public.shifts; cnt integer; cash_total numeric; cash_refunds numeric;
BEGIN
  s := public.waiter_device_staff(session_hash);
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR sh.status <> 'open' THEN RAISE EXCEPTION 'Shift is not open'; END IF;
  IF sh.staff_id IS DISTINCT FROM s.id THEN RAISE EXCEPTION 'Not your shift'; END IF;
  IF closing IS NULL OR closing < 0 OR closing > 1000000 THEN RAISE EXCEPTION 'Invalid closing cash'; END IF;
  SELECT count(*), coalesce(sum(total) FILTER (WHERE payment_method = 'cash'), 0)
    INTO cnt, cash_total FROM public.orders WHERE shift_id = sid AND status = 'Completed';
  SELECT coalesce(sum(amount), 0) INTO cash_refunds FROM public.refunds
   WHERE shift_id = sid AND payment_method = 'cash';
  UPDATE public.shifts SET status = 'closed', closed_at = now(), closing_cash = closing,
    order_count = cnt, expected_total = sh.opening_cash + cash_total - cash_refunds,
    notes = left(coalesce(shift_notes, ''), 1000)
  WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.waiter_close_shift(text, uuid, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_close_shift(text, uuid, numeric, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_place_pos_order(
  session_hash text, cart jsonb, table_label text, customer_label text, payment text, sid uuid
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; item jsonb; p public.menu_products; q integer;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint; sh public.shifts;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR sh.restaurant_id <> s.restaurant_id OR sh.staff_id IS DISTINCT FROM s.id OR sh.status <> 'open' THEN
    RAISE EXCEPTION 'Open your shift first';
  END IF;
  IF cart IS NULL OR jsonb_typeof(cart) <> 'array' OR jsonb_array_length(cart) NOT BETWEEN 1 AND 50
     OR length(coalesce(table_label, '')) > 40 OR length(coalesce(customer_label, '')) > 100 THEN
    RAISE EXCEPTION 'Invalid sale';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(cart) LOOP
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    SELECT * INTO p FROM public.menu_products
     WHERE id = (item->>'id')::uuid AND restaurant_id = s.restaurant_id AND available;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item unavailable'; END IF;
    total_price := total_price + p.price * q;
    verified := verified || jsonb_build_array(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', q));
  END LOOP;
  INSERT INTO public.orders(restaurant_id, user_id, created_by, created_by_staff_id, shift_id, items,
                            total, subtotal, table_number, customer_name, payment_method, status, completed_at)
  VALUES (s.restaurant_id, NULL, NULL, s.id, sid, verified, total_price, total_price,
          coalesce(nullif(trim(table_label), ''), 'Counter'),
          left(coalesce(customer_label, ''), 100), payment, 'Completed', now())
  RETURNING number INTO order_number;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.waiter_place_pos_order(text, jsonb, text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_place_pos_order(text, jsonb, text, text, text, uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_accept_order(session_hash text, oid uuid, minutes integer)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; o public.orders; v_ready timestamptz;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF minutes IS NULL OR minutes < 1 OR minutes > 120 THEN RAISE EXCEPTION 'Choose prep time between 1 and 120 minutes'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND OR o.restaurant_id <> s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF o.status NOT IN ('Pending', 'Confirmed') THEN RAISE EXCEPTION 'Order is not pending'; END IF;
  v_ready := now() + make_interval(mins => minutes);
  UPDATE public.orders SET status = 'Preparing', prep_minutes = minutes, accepted_at = now(),
    ready_at = v_ready, accepted_by = NULL, accepted_by_staff_id = s.id WHERE id = oid;
  RETURN v_ready;
END $$;
REVOKE ALL ON FUNCTION public.waiter_accept_order(text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_accept_order(text, uuid, integer) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_update_order_status(session_hash text, oid uuid, new_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; o public.orders;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF new_status NOT IN ('Ready', 'Completed', 'Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND OR o.restaurant_id <> s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
  -- order_status_guard trigger enforces the transition map.
  UPDATE public.orders SET status = new_status WHERE id = oid;
END $$;
REVOKE ALL ON FUNCTION public.waiter_update_order_status(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text, uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_toggle_product(session_hash text, pid uuid, is_available boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff;
BEGIN
  s := public.waiter_device_staff(session_hash);
  UPDATE public.menu_products SET available = is_available
   WHERE id = pid AND restaurant_id = s.restaurant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.waiter_toggle_product(text, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_toggle_product(text, uuid, boolean) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.waiter_refund_order(
  session_hash text, oid uuid, refund_amount numeric, refund_reason text, refund_payment text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; o public.orders; already numeric; actor_shift uuid; new_id uuid;
BEGIN
  s := public.waiter_device_staff(session_hash);
  SELECT * INTO o FROM public.orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND OR o.restaurant_id <> s.restaurant_id THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF o.status <> 'Completed' THEN RAISE EXCEPTION 'Only completed sales can be refunded'; END IF;
  IF refund_payment IS NULL OR refund_payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  IF refund_reason IS NULL OR length(trim(refund_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Write a refund reason (3-500 characters)';
  END IF;
  IF refund_amount IS NULL OR refund_amount <= 0 OR refund_amount <> round(refund_amount, 3) THEN
    RAISE EXCEPTION 'Invalid refund amount';
  END IF;
  SELECT coalesce(sum(amount), 0) INTO already FROM public.refunds WHERE order_id = oid;
  IF refund_amount > o.total - already THEN
    RAISE EXCEPTION 'Refund is more than the remaining %', (o.total - already);
  END IF;
  SELECT id INTO actor_shift FROM public.shifts
   WHERE restaurant_id = s.restaurant_id AND staff_id = s.id AND status = 'open' FOR UPDATE;
  IF refund_payment = 'cash' AND actor_shift IS NULL THEN
    RAISE EXCEPTION 'Open your shift first to refund cash';
  END IF;
  INSERT INTO public.refunds(restaurant_id, order_id, shift_id, created_by, created_by_staff_id, amount, payment_method, reason)
  VALUES (s.restaurant_id, oid, actor_shift, NULL, s.id, refund_amount, refund_payment, trim(refund_reason))
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.waiter_refund_order(text, uuid, numeric, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_refund_order(text, uuid, numeric, text, text) TO anon, authenticated;

-- Owner close_shift must also handle device shifts (staff_id, no user_id)
-- and subtract cash refunds. Replace with the same math as waiter_close_shift.
CREATE OR REPLACE FUNCTION public.close_shift(sid uuid, closing numeric, shift_notes text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sh public.shifts; cnt integer; cash_total numeric; cash_refunds numeric;
BEGIN
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR sh.status <> 'open' THEN RAISE EXCEPTION 'Shift is not open'; END IF;
  IF (sh.user_id IS NULL OR sh.user_id <> auth.uid()) AND NOT public.is_restaurant_owner(sh.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF closing IS NULL OR closing < 0 OR closing > 1000000 THEN RAISE EXCEPTION 'Invalid closing cash'; END IF;
  SELECT count(*), coalesce(sum(total) FILTER (WHERE payment_method = 'cash'), 0)
    INTO cnt, cash_total FROM public.orders WHERE shift_id = sid AND status = 'Completed';
  SELECT coalesce(sum(amount), 0) INTO cash_refunds FROM public.refunds
   WHERE shift_id = sid AND payment_method = 'cash';
  UPDATE public.shifts SET status = 'closed', closed_at = now(), closing_cash = closing,
    order_count = cnt, expected_total = sh.opening_cash + cash_total - cash_refunds,
    notes = left(coalesce(shift_notes, ''), 1000)
  WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.close_shift(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_shift(uuid, numeric, text) TO authenticated;
