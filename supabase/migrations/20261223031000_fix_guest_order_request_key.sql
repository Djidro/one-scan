-- StampFlow fix: guest order failed with
--   column reference "request_key" is ambiguous
-- Cause: in place_guest_order, the ON CONFLICT inference predicate
--   ON CONFLICT (request_key) WHERE user_id IS NULL AND request_key IS NOT NULL
-- references orders.request_key, which collides with the request_key
-- function parameter in PL/pgSQL variable substitution.
-- Fix: keep the exact RPC signature / named arguments the client uses
-- (restaurant_slug, qr_id, table_label, customer_label, cart, request_key),
-- copy parameters into v_* locals, qualify every column reference, and
-- replace ON CONFLICT with a unique_violation handler for idempotency.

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
BEGIN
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
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]+$'
       OR (item->>'id') IS NULL
       OR (item->>'id') !~ '^[0-9a-fA-F-]{36}$' THEN
      RAISE EXCEPTION 'Invalid order item';
    END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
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
    -- Concurrent retry with the same request_key: return the original order.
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
