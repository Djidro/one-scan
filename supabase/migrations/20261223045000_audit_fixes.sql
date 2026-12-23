-- StampFlow audit fixes (waiter/owner): shift tamper-proofing, order
-- status transitions, and close-vs-sale/refund races.
-- Depends on 20261223010000 (staff/shifts/POS), 20261223020000 (accept)
-- and 20261223040000 (refunds). No data is changed or deleted.

-- 1) Shifts are written only by the open_shift/close_shift RPCs.
-- Previously any member could INSERT/UPDATE their own shift row directly
-- through PostgREST (change opening_cash after selling, fake a closed
-- shift with a chosen expected_total, ...), bypassing close_shift.
DROP POLICY IF EXISTS shifts_own_insert ON public.shifts;
DROP POLICY IF EXISTS shifts_own_update ON public.shifts;
REVOKE INSERT, UPDATE ON public.shifts FROM authenticated;
-- SELECT policies (owner all, own for waiter) are unchanged.

-- 2) Order status transitions. Previously a member could set any status
-- from the order dialog / direct update: Pending -> Completed (skipping
-- accept + countdown, then refundable), Preparing -> Pending (re-accept
-- and reset the countdown), Ready -> Preparing, etc.
-- Allowed: Pending/Confirmed -> Preparing only via accept_order (it sets
-- prep_minutes/accepted_at/ready_at in the same update; a status-only
-- update cannot, because authenticated may update only the status
-- column), Pending/Confirmed -> Cancelled, Preparing -> Ready/Cancelled,
-- Ready -> Completed/Cancelled. Completed/Cancelled stay final.
CREATE OR REPLACE FUNCTION public.order_status_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF OLD.status IN ('Completed', 'Cancelled') THEN
    RAISE EXCEPTION 'Final orders cannot be reopened';
  END IF;
  IF NOT (
    (OLD.status IN ('Pending', 'Confirmed') AND NEW.status = 'Cancelled')
    OR (OLD.status IN ('Pending', 'Confirmed') AND NEW.status = 'Preparing'
        AND NEW.prep_minutes IS NOT NULL AND NEW.accepted_at IS NOT NULL
        AND NEW.ready_at IS NOT NULL)
    OR (OLD.status = 'Preparing' AND NEW.status IN ('Ready', 'Cancelled'))
    OR (OLD.status = 'Ready' AND NEW.status IN ('Completed', 'Cancelled'))
  ) THEN
    RAISE EXCEPTION 'Order cannot move from % to %', OLD.status, NEW.status;
  END IF;
  IF NEW.status = 'Completed' THEN NEW.completed_at = now(); END IF;
  INSERT INTO public.audit_logs(restaurant_id, actor_id, action, record_id)
  VALUES (NEW.restaurant_id, auth.uid(), 'Order status: ' || NEW.status, NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.order_status_guard() FROM PUBLIC, anon, authenticated;

-- Accept also covers legacy Confirmed orders (they were stuck: the UI
-- offered only a free status select for them).
CREATE OR REPLACE FUNCTION public.accept_order(order_id uuid, minutes integer)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders; v_ready timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to accept orders'; END IF;
  IF minutes IS NULL OR minutes < 1 OR minutes > 120 THEN
    RAISE EXCEPTION 'Choose prep time between 1 and 120 minutes';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF NOT public.is_restaurant_member(o.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF o.status NOT IN ('Pending', 'Confirmed') THEN
    RAISE EXCEPTION 'Order is not pending';
  END IF;
  v_ready := now() + make_interval(mins => minutes);
  UPDATE public.orders
     SET status = 'Preparing',
         prep_minutes = minutes,
         accepted_at = now(),
         ready_at = v_ready,
         accepted_by = auth.uid()
   WHERE id = order_id;
  RETURN v_ready;
END $$;
REVOKE ALL ON FUNCTION public.accept_order(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_order(uuid, integer) TO authenticated, service_role;

-- 3) POS sale locks the shift row. Previously place_pos_order only
-- checked the shift was open, so a sale racing close_shift could land
-- on an already-closed shift after expected cash was computed, making
-- the closed-shift report variance wrong. Now sale and close serialise
-- on the shift row: whichever runs second sees the other's result.
CREATE OR REPLACE FUNCTION public.place_pos_order(
  rid uuid, cart jsonb, table_label text, customer_label text,
  payment text, sid uuid
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb; p public.menu_products; q integer; s public.shifts;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_member(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF payment NOT IN ('cash', 'card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  SELECT * INTO s FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR s.restaurant_id <> rid OR s.user_id <> auth.uid()
     OR s.status <> 'open' THEN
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
                            payment_method, status, completed_at)
  VALUES (rid, auth.uid(), auth.uid(), sid, verified, total_price, total_price,
          coalesce(nullif(trim(table_label), ''), 'Counter'),
          left(coalesce(customer_label, ''), 100), payment, 'Completed', now())
  RETURNING number INTO order_number;
  RETURN order_number;
END $$;
REVOKE ALL ON FUNCTION public.place_pos_order(uuid, jsonb, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_pos_order(uuid, jsonb, text, text, text, uuid) TO authenticated;

-- 4) Refund locks the actor's shift row for the same reason: a cash
-- refund racing close_shift could be linked to the shift after expected
-- cash was computed (drawer short with no explanation in the report).
-- After waiting on the lock, a shift that closed meanwhile no longer
-- counts as open.
CREATE OR REPLACE FUNCTION public.refund_order(
  oid uuid, refund_amount numeric, refund_reason text, refund_payment text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.orders;
  already numeric;
  actor_shift uuid;
  shift_status text;
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  -- Lock the order so two partial refunds cannot both pass the cap.
  SELECT * INTO o FROM public.orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND OR NOT public.is_restaurant_member(o.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF o.status <> 'Completed' THEN
    RAISE EXCEPTION 'Only completed sales can be refunded';
  END IF;
  IF refund_payment IS NULL OR refund_payment NOT IN ('cash', 'card') THEN
    RAISE EXCEPTION 'Choose cash or card';
  END IF;
  IF refund_reason IS NULL OR length(trim(refund_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Write a refund reason (3-500 characters)';
  END IF;
  IF refund_amount IS NULL OR refund_amount <= 0
     OR refund_amount <> round(refund_amount, 3) THEN
    RAISE EXCEPTION 'Invalid refund amount';
  END IF;
  SELECT coalesce(sum(amount), 0) INTO already
    FROM public.refunds WHERE order_id = oid;
  IF refund_amount > o.total - already THEN
    RAISE EXCEPTION 'Refund is more than the remaining %', (o.total - already);
  END IF;
  -- Link (and lock) the actor's open shift in this cafe. Cash leaves
  -- that drawer, so a cash refund needs an open shift to adjust.
  SELECT id, status INTO actor_shift, shift_status FROM public.shifts
   WHERE restaurant_id = o.restaurant_id AND user_id = auth.uid() AND status = 'open'
   FOR UPDATE;
  IF shift_status IS DISTINCT FROM 'open' THEN
    actor_shift := NULL;
  END IF;
  IF refund_payment = 'cash' AND actor_shift IS NULL THEN
    RAISE EXCEPTION 'Open your shift first to refund cash';
  END IF;
  INSERT INTO public.refunds(restaurant_id, order_id, shift_id, created_by,
                             amount, payment_method, reason)
  VALUES (o.restaurant_id, oid, actor_shift, auth.uid(),
          refund_amount, refund_payment, trim(refund_reason))
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.refund_order(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_order(uuid, numeric, text, text) TO authenticated;
