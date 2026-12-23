-- StampFlow Batch 1: guest QR ordering (no sign-in).
-- Customer scans table QR, gives name + table; prices always from DB,
-- available items only. Order tracking uses existing get_order_status(uuid).

ALTER TABLE public.orders ALTER COLUMN user_id DROP NOT NULL;

-- Guest idempotency: one order per client request_key (signed-in constraint
-- orders_user_request_key cannot cover NULL user_id).
CREATE UNIQUE INDEX IF NOT EXISTS orders_guest_request_key
  ON public.orders(request_key) WHERE user_id IS NULL AND request_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_guest_recent_idx
  ON public.orders(restaurant_id, table_number, created_at DESC) WHERE user_id IS NULL;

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
BEGIN
  SELECT * INTO r FROM public.restaurants WHERE slug = restaurant_slug;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found'; END IF;

  -- Retry of an already-placed guest order returns the original.
  IF place_guest_order.request_key IS NOT NULL THEN
    SELECT o.id, o.number INTO v_id, v_number FROM public.orders o
      WHERE o.user_id IS NULL AND o.restaurant_id = r.id
        AND o.request_key = place_guest_order.request_key;
    IF FOUND THEN RETURN QUERY SELECT v_id, v_number; RETURN; END IF;
  END IF;

  v_name := trim(coalesce(customer_label, ''));
  IF length(v_name) NOT BETWEEN 2 AND 100 THEN
    RAISE EXCEPTION 'Enter your name';
  END IF;
  v_label := trim(coalesce(table_label, ''));
  -- A valid active QR for this restaurant pins the table label server-side.
  IF qr_id IS NOT NULL THEN
    SELECT q.table_label INTO v_label FROM public.qr_codes q
      WHERE q.id = qr_id AND q.restaurant_id = r.id AND q.active;
    IF v_label IS NULL THEN RAISE EXCEPTION 'This QR code is not active'; END IF;
  END IF;
  IF length(v_label) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'Enter your table'; END IF;
  IF cart IS NULL OR jsonb_typeof(cart) <> 'array'
     OR jsonb_array_length(cart) NOT BETWEEN 1 AND 50 THEN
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

  FOR item IN SELECT * FROM jsonb_array_elements(cart) LOOP
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]+$'
       OR (item->>'id') IS NULL
       OR (item->>'id') !~ '^[0-9a-fA-F-]{36}$' THEN
      RAISE EXCEPTION 'Invalid order item';
    END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    SELECT * INTO p FROM public.menu_products
      WHERE menu_products.id = (item->>'id')::uuid
        AND restaurant_id = r.id AND available;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item unavailable'; END IF;
    total_price := total_price + p.price * q;
    verified := verified || jsonb_build_array(
      jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', q));
  END LOOP;

  INSERT INTO public.orders(restaurant_id, user_id, items, total, subtotal,
                            table_number, customer_name, request_key)
    VALUES (r.id, NULL, verified, total_price, total_price, v_label, v_name,
            place_guest_order.request_key)
    ON CONFLICT (request_key) WHERE user_id IS NULL AND request_key IS NOT NULL
    DO NOTHING
    RETURNING orders.id, orders.number INTO v_id, v_number;
  IF v_id IS NULL THEN
    SELECT o.id, o.number INTO v_id, v_number FROM public.orders o
      WHERE o.user_id IS NULL AND o.restaurant_id = r.id
        AND o.request_key = place_guest_order.request_key;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Order could not be placed'; END IF;
  END IF;
  RETURN QUERY SELECT v_id, v_number;
END $$;
REVOKE ALL ON FUNCTION public.place_guest_order(text, uuid, text, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_guest_order(text, uuid, text, text, jsonb, uuid)
  TO anon, authenticated, service_role;
