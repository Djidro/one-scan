-- Duplicate order protection: client-supplied idempotency key + 20-second identical-cart guard.
ALTER TABLE public.orders ADD COLUMN request_key uuid, ADD COLUMN cart_hash text;
-- NULLs never conflict, so orders without a key are unaffected.
ALTER TABLE public.orders ADD CONSTRAINT orders_user_request_key UNIQUE (user_id, request_key);
CREATE INDEX orders_cart_hash_idx ON public.orders(user_id, restaurant_id, cart_hash, created_at);

DROP FUNCTION public.place_order(uuid, jsonb, text);
CREATE FUNCTION public.place_order(rid uuid, cart jsonb, table_label text, request_key uuid DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb; p public.menu_products; q integer; total_price numeric := 0; verified jsonb := '[]';
        order_number bigint; v_hash text; v_label text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to order'; END IF;
  -- Retry of an already-placed order: return the original number without consuming quota.
  IF place_order.request_key IS NOT NULL THEN
    SELECT o.number INTO order_number FROM public.orders o
      WHERE o.user_id = auth.uid() AND o.restaurant_id = rid AND o.request_key = place_order.request_key;
    IF FOUND THEN RETURN order_number; END IF;
  END IF;
  IF NOT public.consume_request('order') THEN RAISE EXCEPTION 'Order limit reached. Try later.'; END IF;
  IF cart IS NULL OR jsonb_typeof(cart) <> 'array' OR jsonb_array_length(cart) NOT BETWEEN 1 AND 50
     OR table_label IS NULL OR length(trim(table_label)) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'Invalid order';
  END IF;
  v_label := trim(table_label);
  FOR item IN SELECT * FROM jsonb_array_elements(cart) LOOP
    IF (item->>'quantity') IS NULL OR (item->>'quantity') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    q := (item->>'quantity')::integer;
    IF q NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    -- Prices always come from the database, never from the client.
    SELECT * INTO p FROM public.menu_products WHERE id = (item->>'id')::uuid AND restaurant_id = rid AND available;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item unavailable'; END IF;
    total_price := total_price + p.price * q;
    verified := verified || jsonb_build_array(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'quantity', q));
  END LOOP;
  SELECT md5(rid::text || '|' || v_label || '|' || coalesce(string_agg(x.pid || ':' || x.qty, ',' ORDER BY x.pid), ''))
    INTO v_hash
    FROM (SELECT e->>'id' AS pid, sum((e->>'quantity')::integer) AS qty FROM jsonb_array_elements(verified) e GROUP BY 1) x;
  SELECT o.number INTO order_number FROM public.orders o
    WHERE o.user_id = auth.uid() AND o.restaurant_id = rid AND o.cart_hash = v_hash
      AND o.status <> 'Cancelled' AND o.created_at > now() - interval '20 seconds'
    ORDER BY o.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN order_number; END IF;
  INSERT INTO public.orders(restaurant_id, user_id, items, total, subtotal, table_number, request_key, cart_hash)
    VALUES (rid, auth.uid(), verified, total_price, total_price, v_label, place_order.request_key, v_hash)
    ON CONFLICT ON CONSTRAINT orders_user_request_key DO NOTHING
    RETURNING number INTO order_number;
  IF order_number IS NULL THEN  -- lost a race with a concurrent identical request
    SELECT o.number INTO order_number FROM public.orders o
      WHERE o.user_id = auth.uid() AND o.restaurant_id = rid AND o.request_key = place_order.request_key;
    IF order_number IS NULL THEN RAISE EXCEPTION 'Order could not be placed'; END IF;
  END IF;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.place_order(uuid, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, jsonb, text, uuid) TO authenticated, service_role;
