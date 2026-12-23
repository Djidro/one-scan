-- StampFlow security hardening (audit 2026-12-23).
-- 1. Shifts/staff: writes only through the checked RPCs / owner invite flow,
--    not direct table writes that bypass shift accounting.
-- 2. Waiter-by-email requires a confirmed email (auth.users), never just the
--    JWT email claim, so an unverified signup cannot claim a waiter invite.
-- 3. Guest orders: strict item validation, no duplicate-line quantity bypass,
--    race-safe rate limits, idempotency scoped per restaurant.
-- 4. Waiter menu guard also covers id/created_at.
-- 5. RLS on service-only tables (defence in depth; grants already deny clients).

-- ---------------------------------------------------------------- shifts
-- App reads shifts; open_shift/close_shift (SECURITY DEFINER) write them.
-- Direct INSERT/UPDATE let a waiter falsify expected_total/order_count,
-- reopen a closed shift or rewrite opening/closing cash via PostgREST.
REVOKE INSERT, UPDATE, DELETE ON public.shifts FROM authenticated;
DROP POLICY IF EXISTS shifts_own_insert ON public.shifts;
DROP POLICY IF EXISTS shifts_own_update ON public.shifts;

-- Staff rows: owner invite (insert) + owner remove (delete) + reads only.
-- No direct UPDATE (claim/redeem run as SECURITY DEFINER), and an insert
-- cannot pre-link a user_id or set timestamps.
REVOKE INSERT, UPDATE, DELETE ON public.restaurant_staff FROM authenticated;
GRANT INSERT (restaurant_id, email, role, invited_by) ON public.restaurant_staff TO authenticated;
GRANT DELETE ON public.restaurant_staff TO authenticated;

-- ------------------------------------------------- waiter email verification
CREATE OR REPLACE FUNCTION public.is_restaurant_waiter(rid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.restaurant_staff s
    WHERE s.restaurant_id = rid AND s.role = 'waiter'
      AND (s.user_id = auth.uid()
           OR (s.user_id IS NULL AND EXISTS (
                 SELECT 1 FROM auth.users u
                 WHERE u.id = auth.uid()
                   AND u.email_confirmed_at IS NOT NULL
                   AND lower(u.email) = s.email)))
  );
$$;
REVOKE ALL ON FUNCTION public.is_restaurant_waiter(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_restaurant_waiter(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.claim_staff_invites()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer; v_email text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u
   WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RETURN 0; END IF;
  UPDATE public.restaurant_staff
     SET user_id = auth.uid(), updated_at = now()
   WHERE user_id IS NULL AND email = v_email;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.claim_staff_invites() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_staff_invites() TO authenticated;

-- A waiter reads only their own claimed row (claim runs before workspace
-- load); the unclaimed-email read is no longer needed.
DROP POLICY IF EXISTS staff_self_read ON public.restaurant_staff;
CREATE POLICY staff_self_read ON public.restaurant_staff FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Invite redemption: an already-claimed member returns without consuming a
-- use; claiming an unclaimed email invite additionally requires a confirmed
-- email and a link that is neither revoked nor expired.
CREATE OR REPLACE FUNCTION public.redeem_staff_invite_link(invite_token_hash text)
RETURNS TABLE(restaurant_id uuid, restaurant_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  link public.staff_invite_links;
  user_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  email_confirmed boolean;
  existing public.restaurant_staff;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first, then open the invite link again'; END IF;
  IF user_email = '' THEN RAISE EXCEPTION 'Your account has no email'; END IF;
  IF invite_token_hash IS NULL OR invite_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'This invite link is not valid';
  END IF;
  SELECT * INTO link FROM public.staff_invite_links
   WHERE token_hash = invite_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invite link is not valid'; END IF;
  IF public.is_restaurant_owner(link.restaurant_id) THEN
    RAISE EXCEPTION 'You already own this cafe';
  END IF;
  SELECT EXISTS (SELECT 1 FROM auth.users u
                  WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
                    AND lower(u.email) = user_email)
    INTO email_confirmed;
  SELECT * INTO existing FROM public.restaurant_staff s
   WHERE s.restaurant_id = link.restaurant_id
     AND (s.user_id = auth.uid() OR s.email = user_email)
   LIMIT 1;
  IF FOUND AND existing.user_id = auth.uid() THEN
    RETURN QUERY SELECT r.id, r.name FROM public.restaurants r WHERE r.id = link.restaurant_id;
    RETURN;
  END IF;
  IF link.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'This invite link was revoked. Ask the owner for a new link.'; END IF;
  IF link.expires_at <= now() THEN RAISE EXCEPTION 'This invite link expired. Ask the owner for a new link.'; END IF;
  IF FOUND THEN
    IF existing.user_id IS NOT NULL THEN
      RAISE EXCEPTION 'This email is already a waiter here. Ask the owner for help.';
    END IF;
    IF NOT email_confirmed THEN
      RAISE EXCEPTION 'Confirm your email first, then open the invite link again.';
    END IF;
    UPDATE public.restaurant_staff
       SET user_id = auth.uid(), updated_at = now()
     WHERE id = existing.id;
    RETURN QUERY SELECT r.id, r.name FROM public.restaurants r WHERE r.id = link.restaurant_id;
    RETURN;
  END IF;
  IF link.use_count >= link.max_uses THEN RAISE EXCEPTION 'This invite link was already used. Ask the owner for a new link.'; END IF;
  INSERT INTO public.restaurant_staff(restaurant_id, email, user_id, role, invited_by)
  VALUES (link.restaurant_id, user_email, auth.uid(), 'waiter', link.created_by);
  UPDATE public.staff_invite_links
     SET use_count = use_count + 1, last_used_at = now()
   WHERE id = link.id;
  RETURN QUERY SELECT r.id, r.name FROM public.restaurants r WHERE r.id = link.restaurant_id;
END $$;
REVOKE ALL ON FUNCTION public.redeem_staff_invite_link(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_staff_invite_link(text) TO authenticated;

-- ------------------------------------------------------------- guest orders
-- Idempotency is per restaurant (the lookup already is); the old global
-- index made the same request_key at another cafe fail the insert.
DROP INDEX IF EXISTS public.orders_guest_request_key;
CREATE UNIQUE INDEX orders_guest_request_key
  ON public.orders(restaurant_id, request_key)
  WHERE user_id IS NULL AND request_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.place_guest_order(
  restaurant_slug text,
  qr_id uuid DEFAULT NULL,
  table_label text DEFAULT 'Collection',
  customer_label text DEFAULT '',
  cart jsonb DEFAULT '[]'::jsonb,
  request_key uuid DEFAULT NULL
)
RETURNS TABLE (id uuid, number bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.restaurants; item jsonb; p public.menu_products; q integer;
  total_price numeric := 0; verified jsonb := '[]';
  v_label text; v_name text; v_id uuid; v_number bigint; recent integer;
  v_qr_id uuid := place_guest_order.qr_id;
  v_cart jsonb := place_guest_order.cart;
  v_request_key uuid := place_guest_order.request_key;
  seen uuid[] := '{}';
BEGIN
  IF restaurant_slug IS NULL OR length(restaurant_slug) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Restaurant not found';
  END IF;
  SELECT rest.* INTO r FROM public.restaurants rest
    WHERE rest.slug = place_guest_order.restaurant_slug;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found'; END IF;

  -- Retry of an already-placed guest order returns the original.
  IF v_request_key IS NOT NULL THEN
    SELECT o.id, o.number INTO v_id, v_number FROM public.orders o
      WHERE o.user_id IS NULL AND o.restaurant_id = r.id
        AND o.request_key = v_request_key;
    IF FOUND THEN RETURN QUERY SELECT v_id, v_number; RETURN; END IF;
  END IF;

  v_name := trim(coalesce(place_guest_order.customer_label, ''));
  IF length(v_name) NOT BETWEEN 2 AND 100 THEN
    RAISE EXCEPTION 'Enter your name';
  END IF;
  v_label := trim(coalesce(place_guest_order.table_label, ''));
  -- A valid active QR for this restaurant pins the table label server-side.
  IF v_qr_id IS NOT NULL THEN
    SELECT qc.table_label INTO v_label FROM public.qr_codes qc
      WHERE qc.id = v_qr_id AND qc.restaurant_id = r.id AND qc.active;
    IF v_label IS NULL THEN RAISE EXCEPTION 'This QR code is not active'; END IF;
  END IF;
  IF length(v_label) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'Enter your table'; END IF;
  IF v_cart IS NULL OR jsonb_typeof(v_cart) <> 'array'
     OR jsonb_array_length(v_cart) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Invalid order';
  END IF;

  -- Serialize guest ordering per cafe so the rate-limit counts below cannot
  -- be raced by concurrent requests (guest volume per cafe is small).
  PERFORM pg_advisory_xact_lock(hashtext('guest-order:' || r.id::text));

  -- Re-check idempotency under the lock (concurrent retry).
  IF v_request_key IS NOT NULL THEN
    SELECT o.id, o.number INTO v_id, v_number FROM public.orders o
      WHERE o.user_id IS NULL AND o.restaurant_id = r.id
        AND o.request_key = v_request_key;
    IF FOUND THEN RETURN QUERY SELECT v_id, v_number; RETURN; END IF;
  END IF;

  -- Abuse guard: max 10 guest orders per table per 10 minutes, 60 per cafe.
  SELECT count(*) INTO recent FROM public.orders o
    WHERE o.user_id IS NULL AND o.restaurant_id = r.id
      AND o.table_number = v_label AND o.created_at > now() - interval '10 minutes';
  IF recent >= 10 THEN RAISE EXCEPTION 'Too many orders. Please ask the waiter.'; END IF;
  SELECT count(*) INTO recent FROM public.orders o
    WHERE o.user_id IS NULL AND o.restaurant_id = r.id
      AND o.created_at > now() - interval '10 minutes';
  IF recent >= 60 THEN RAISE EXCEPTION 'Too many orders. Please ask the waiter.'; END IF;

  FOR item IN SELECT * FROM jsonb_array_elements(v_cart) LOOP
    -- Strict shapes first, so casts below can never throw raw DB errors and
    -- duplicate lines cannot multiply the per-item quantity cap.
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]{1,2}$'
       OR (item->>'id') IS NULL
       OR (item->>'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'Invalid order item';
    END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    IF (item->>'id')::uuid = ANY (seen) THEN
      RAISE EXCEPTION 'Invalid order item';
    END IF;
    seen := seen || (item->>'id')::uuid;
    SELECT mp.* INTO p FROM public.menu_products mp
      WHERE mp.id = (item->>'id')::uuid
        AND mp.restaurant_id = r.id AND mp.available;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item unavailable'; END IF;
    total_price := total_price + p.price * q;
    verified := verified || jsonb_build_array(
      jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', q));
  END LOOP;

  BEGIN
    INSERT INTO public.orders AS o (restaurant_id, user_id, items, total, subtotal,
                              table_number, customer_name, request_key)
      VALUES (r.id, NULL, verified, total_price, total_price, v_label, v_name,
              v_request_key)
      RETURNING o.id, o.number INTO v_id, v_number;
  EXCEPTION WHEN unique_violation THEN
    v_id := NULL; v_number := NULL;
  END;
  IF v_id IS NULL THEN
    SELECT o.id, o.number INTO v_id, v_number FROM public.orders o
      WHERE o.user_id IS NULL AND o.restaurant_id = r.id
        AND o.request_key = v_request_key;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Order could not be placed'; END IF;
  END IF;
  RETURN QUERY SELECT v_id, v_number;
END $$;
REVOKE ALL ON FUNCTION public.place_guest_order(text, uuid, text, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_guest_order(text, uuid, text, text, jsonb, uuid)
  TO anon, authenticated, service_role;

-- ------------------------------------------------------- waiter menu guard
CREATE OR REPLACE FUNCTION public.guard_waiter_menu_edit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_restaurant_owner(OLD.restaurant_id) THEN RETURN NEW; END IF;
  IF public.is_restaurant_waiter(OLD.restaurant_id) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.price IS DISTINCT FROM OLD.price
       OR NEW.image_url IS DISTINCT FROM OLD.image_url
       OR NEW.ingredients IS DISTINCT FROM OLD.ingredients
       OR NEW.allergens IS DISTINCT FROM OLD.allergens
       OR NEW.dietary IS DISTINCT FROM OLD.dietary THEN
      RAISE EXCEPTION 'Waiters can only change availability. Ask the owner to edit the menu.';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------- service-only tables: enable RLS
-- No policies: anon/authenticated stay denied even if a grant is added by
-- mistake later. service_role bypasses RLS as before.
ALTER TABLE public.request_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scan_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
