-- Offline POS sync idempotency: request_key on POS sales (existing orders.request_key,
-- existing unique indexes orders_user_request_key + orders_guest_request_key cover dedupe).
-- No new tables/columns. Duplicate sync returns original order number.
DROP FUNCTION IF EXISTS public.place_pos_order(uuid, jsonb, text, text, text, uuid);
DROP FUNCTION IF EXISTS public.waiter_place_pos_order(text, jsonb, text, text, text, uuid);
CREATE OR REPLACE FUNCTION public.place_pos_order(
  rid uuid, cart jsonb, table_label text, customer_label text,
  payment text, sid uuid, request_key uuid DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb; p public.menu_products; q integer; s public.shifts;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint;
BEGIN
  IF request_key IS NOT NULL THEN
    SELECT number INTO order_number FROM public.orders WHERE restaurant_id=rid AND request_key=place_pos_order.request_key;
    IF FOUND THEN RETURN order_number; END IF;
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_restaurant_member(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  SELECT * INTO s FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR s.restaurant_id <> rid OR s.user_id <> auth.uid()
     OR (s.status <> 'open' AND request_key IS NULL) THEN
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
  INSERT INTO public.orders(restaurant_id, user_id, created_by, shift_id, items,
                            total, subtotal, table_number, customer_name,
                            payment_method, status, completed_at, request_key)
  VALUES (rid, auth.uid(), auth.uid(), sid, verified, total_price, total_price,
          coalesce(nullif(trim(table_label), ''), 'Counter'),
          left(coalesce(customer_label, ''), 100), payment, 'Completed', now(), request_key)
  RETURNING number INTO order_number;
  IF s.status='closed' AND payment='cash' THEN
    UPDATE public.shifts SET order_count=coalesce(order_count,0)+1, expected_total=coalesce(expected_total,opening_cash)+total_price WHERE id=sid;
  END IF;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.place_pos_order(uuid, jsonb, text, text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_pos_order(uuid, jsonb, text, text, text, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.waiter_place_pos_order(
  session_hash text, cart jsonb, table_label text, customer_label text, payment text, sid uuid, request_key uuid DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; item jsonb; p public.menu_products; q integer;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint; sh public.shifts;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF request_key IS NOT NULL THEN
    SELECT number INTO order_number FROM public.orders WHERE restaurant_id=s.restaurant_id AND request_key=waiter_place_pos_order.request_key;
    IF FOUND THEN RETURN order_number; END IF;
  END IF;
  IF payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR sh.restaurant_id <> s.restaurant_id OR sh.staff_id IS DISTINCT FROM s.id OR (sh.status <> 'open' AND request_key IS NULL) THEN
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
                            total, subtotal, table_number, customer_name, payment_method, status, completed_at, request_key)
  VALUES (s.restaurant_id, NULL, NULL, s.id, sid, verified, total_price, total_price,
          coalesce(nullif(trim(table_label), ''), 'Counter'),
          left(coalesce(customer_label, ''), 100), payment, 'Completed', now(), request_key)
  RETURNING number INTO order_number;
  IF sh.status='closed' AND payment='cash' THEN
    UPDATE public.shifts SET order_count=coalesce(order_count,0)+1, expected_total=coalesce(expected_total,opening_cash)+total_price WHERE id=sid;
  END IF;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.waiter_place_pos_order(text, jsonb, text, text, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_place_pos_order(text, jsonb, text, text, text, uuid, uuid) TO anon, authenticated;
