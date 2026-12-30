-- Offline POS sync idempotency (rewritten 2026-12-30 to match the live DB).
--
-- Live tables used here ONLY: public.orders, public.shifts,
-- public.menu_products, public.restaurant_staff (via waiter_device_staff).
-- No other tables are referenced;
-- this migration must not reference them.
--
-- How it works:
-- * orders.request_key already exists live; the ADD COLUMN below is a no-op
--   safeguard so this file also applies on a fresh database.
-- * A partial unique index on (restaurant_id, request_key) guarantees one
--   order per offline sale. Existing indexes orders_user_request_key
--   (user_id, request_key) and orders_guest_request_key
--   (restaurant_id, request_key WHERE user_id IS NULL) stay untouched.
-- * place_pos_order / waiter_place_pos_order are the actual POS sale RPCs
--   (latest bodies: 20261223045000_audit_fixes.sql and
--   20261223130000_waiter_pin_device.sql) with one added parameter,
--   request_key uuid DEFAULT NULL. The old 6-argument versions are dropped
--   so PostgREST calls are never ambiguous; the app already sends
--   request_key and falls back only while this migration is unapplied.
-- * Duplicate sync (same request_key) returns the original order number
--   and inserts nothing. Auth/session is checked BEFORE the dedupe lookup.
-- * An offline sale synced after its shift closed still records (only when
--   request_key is present and the shift belongs to the actor): order_count
--   +1 always, expected_total += total for cash only, matching close_shift.
-- * Safe to re-run: every statement is idempotent.

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS request_key uuid;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.orders
     WHERE request_key IS NOT NULL
     GROUP BY restaurant_id, request_key
    HAVING count(*) > 1
  ) THEN
    RAISE WARNING 'orders has duplicate (restaurant_id, request_key) rows; skipping orders_pos_request_key index';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS orders_pos_request_key
      ON public.orders (restaurant_id, request_key)
      WHERE request_key IS NOT NULL;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.place_pos_order(uuid, jsonb, text, text, text, uuid);
DROP FUNCTION IF EXISTS public.waiter_place_pos_order(text, jsonb, text, text, text, uuid);

CREATE OR REPLACE FUNCTION public.place_pos_order(
  rid uuid, cart jsonb, table_label text, customer_label text,
  payment text, sid uuid, request_key uuid DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb; p public.menu_products; q integer; s public.shifts;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint;
        v_request_key uuid := place_pos_order.request_key;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_member(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF v_request_key IS NOT NULL THEN
    SELECT o.number INTO order_number FROM public.orders o
     WHERE o.restaurant_id = rid AND o.request_key = v_request_key;
    IF FOUND THEN RETURN order_number; END IF;
  END IF;
  IF payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  SELECT * INTO s FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR s.restaurant_id <> rid OR s.user_id <> auth.uid()
     OR (s.status <> 'open' AND v_request_key IS NULL) THEN
    RAISE EXCEPTION 'Open your shift first';
  END IF;
  IF cart IS NULL OR jsonb_typeof(cart) <> 'array'
     OR jsonb_array_length(cart) NOT BETWEEN 1 AND 50
     OR length(coalesce(table_label, '')) > 40
     OR length(coalesce(customer_label, '')) > 100 THEN
    RAISE EXCEPTION 'Invalid sale';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(cart) LOOP
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Invalid quantity';
    END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    SELECT * INTO p FROM public.menu_products
     WHERE id = (item->>'id')::uuid AND restaurant_id = rid AND available;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item unavailable'; END IF;
    total_price := total_price + p.price * q;
    verified := verified || jsonb_build_array(
      jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', q));
  END LOOP;
  BEGIN
    INSERT INTO public.orders(restaurant_id, user_id, created_by, shift_id, items,
                              total, subtotal, table_number, customer_name,
                              payment_method, status, completed_at, request_key)
    VALUES (rid, auth.uid(), auth.uid(), sid, verified, total_price, total_price,
            coalesce(nullif(trim(table_label), ''), 'Counter'),
            left(coalesce(customer_label, ''), 100), payment, 'Completed', now(),
            v_request_key)
    RETURNING number INTO order_number;
  EXCEPTION WHEN unique_violation THEN
    SELECT o.number INTO order_number FROM public.orders o
     WHERE o.restaurant_id = rid AND o.request_key = v_request_key;
    IF order_number IS NULL THEN RAISE; END IF;
    RETURN order_number;
  END;
  IF s.status = 'closed' THEN
    UPDATE public.shifts
       SET order_count = coalesce(order_count, 0) + 1,
           expected_total = coalesce(expected_total, opening_cash)
                            + CASE WHEN payment = 'cash' THEN total_price ELSE 0 END
     WHERE id = sid;
  END IF;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.place_pos_order(uuid, jsonb, text, text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_pos_order(uuid, jsonb, text, text, text, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.waiter_place_pos_order(
  session_hash text, cart jsonb, table_label text, customer_label text,
  payment text, sid uuid, request_key uuid DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; item jsonb; p public.menu_products; q integer;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint;
        sh public.shifts;
        v_request_key uuid := waiter_place_pos_order.request_key;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF v_request_key IS NOT NULL THEN
    SELECT o.number INTO order_number FROM public.orders o
     WHERE o.restaurant_id = s.restaurant_id AND o.request_key = v_request_key;
    IF FOUND THEN RETURN order_number; END IF;
  END IF;
  IF payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR sh.restaurant_id <> s.restaurant_id
     OR sh.staff_id IS DISTINCT FROM s.id
     OR (sh.status <> 'open' AND v_request_key IS NULL) THEN
    RAISE EXCEPTION 'Open your shift first';
  END IF;
  IF cart IS NULL OR jsonb_typeof(cart) <> 'array'
     OR jsonb_array_length(cart) NOT BETWEEN 1 AND 50
     OR length(coalesce(table_label, '')) > 40
     OR length(coalesce(customer_label, '')) > 100 THEN
    RAISE EXCEPTION 'Invalid sale';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(cart) LOOP
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Invalid quantity';
    END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    SELECT * INTO p FROM public.menu_products
     WHERE id = (item->>'id')::uuid AND restaurant_id = s.restaurant_id AND available;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item unavailable'; END IF;
    total_price := total_price + p.price * q;
    verified := verified || jsonb_build_array(
      jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', q));
  END LOOP;
  BEGIN
    INSERT INTO public.orders(restaurant_id, user_id, created_by, created_by_staff_id,
                              shift_id, items, total, subtotal, table_number,
                              customer_name, payment_method, status, completed_at,
                              request_key)
    VALUES (s.restaurant_id, NULL, NULL, s.id, sid, verified, total_price, total_price,
            coalesce(nullif(trim(table_label), ''), 'Counter'),
            left(coalesce(customer_label, ''), 100), payment, 'Completed', now(),
            v_request_key)
    RETURNING number INTO order_number;
  EXCEPTION WHEN unique_violation THEN
    SELECT o.number INTO order_number FROM public.orders o
     WHERE o.restaurant_id = s.restaurant_id AND o.request_key = v_request_key;
    IF order_number IS NULL THEN RAISE; END IF;
    RETURN order_number;
  END;
  IF sh.status = 'closed' THEN
    UPDATE public.shifts
       SET order_count = coalesce(order_count, 0) + 1,
           expected_total = coalesce(expected_total, opening_cash)
                            + CASE WHEN payment = 'cash' THEN total_price ELSE 0 END
     WHERE id = sid;
  END IF;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.waiter_place_pos_order(text, jsonb, text, text, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_place_pos_order(text, jsonb, text, text, text, uuid, uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
