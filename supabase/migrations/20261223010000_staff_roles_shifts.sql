-- StampFlow staff roles (waiter), shifts and POS sales.
-- Owner keeps full access. Waiter: sales (POS), menu, orders, own shifts.
-- Everything else (customers, analytics, campaigns, referrals, QR, settings,
-- rewards, staff) stays owner-only. Customer/public policies are unchanged.

CREATE TABLE public.restaurant_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 255 AND email LIKE '%@%'),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  role text NOT NULL DEFAULT 'waiter' CHECK (role IN ('waiter')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, email)
);
CREATE INDEX restaurant_staff_user_idx ON public.restaurant_staff(user_id);
CREATE INDEX restaurant_staff_email_idx ON public.restaurant_staff(email);

CREATE TABLE public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  opening_cash numeric(12,3) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  closing_cash numeric(12,3) CHECK (closing_cash IS NULL OR closing_cash >= 0),
  expected_total numeric(12,3),
  order_count integer NOT NULL DEFAULT 0 CHECK (order_count >= 0),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open' AND closed_at IS NULL) OR (status = 'closed' AND closed_at IS NOT NULL))
);
-- One open shift per person per restaurant.
CREATE UNIQUE INDEX shifts_one_open_idx ON public.shifts(restaurant_id, user_id) WHERE status = 'open';
CREATE INDEX shifts_restaurant_idx ON public.shifts(restaurant_id, opened_at DESC);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES public.shifts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_method text CHECK (payment_method IS NULL OR payment_method IN ('cash','card')),
  ADD COLUMN IF NOT EXISTS customer_name text NOT NULL DEFAULT '' CHECK (length(customer_name) <= 100);
CREATE INDEX IF NOT EXISTS orders_shift_idx ON public.orders(shift_id);

-- Helpers (SECURITY DEFINER so policies do not recurse through RLS).
CREATE OR REPLACE FUNCTION public.is_restaurant_owner(rid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = rid AND r.owner_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.is_restaurant_waiter(rid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.restaurant_staff s
    WHERE s.restaurant_id = rid AND s.role = 'waiter'
      AND (s.user_id = auth.uid()
           OR (s.user_id IS NULL AND s.email = lower(coalesce(auth.jwt() ->> 'email', ''))))
  );
$$;
CREATE OR REPLACE FUNCTION public.is_restaurant_member(rid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_restaurant_owner(rid) OR public.is_restaurant_waiter(rid);
$$;
REVOKE ALL ON FUNCTION public.is_restaurant_owner(uuid), public.is_restaurant_waiter(uuid), public.is_restaurant_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_restaurant_owner(uuid), public.is_restaurant_waiter(uuid), public.is_restaurant_member(uuid) TO authenticated, service_role;

-- Claim staff invites matching the signed-in email.
CREATE OR REPLACE FUNCTION public.claim_staff_invites()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  UPDATE public.restaurant_staff
     SET user_id = auth.uid(), updated_at = now()
   WHERE user_id IS NULL AND email = lower(coalesce(auth.jwt() ->> 'email', ''));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.claim_staff_invites() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_staff_invites() TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.restaurant_staff TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shifts TO authenticated;
GRANT ALL ON public.restaurant_staff, public.shifts TO service_role;
ALTER TABLE public.restaurant_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;

-- Staff: owner manages; waiter reads only their own row.
CREATE POLICY staff_owner_all ON public.restaurant_staff FOR ALL TO authenticated
  USING (public.is_restaurant_owner(restaurant_id))
  WITH CHECK (public.is_restaurant_owner(restaurant_id));
CREATE POLICY staff_self_read ON public.restaurant_staff FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Shifts: owner reads all; member reads/inserts/updates only their own.
CREATE POLICY shifts_owner_read ON public.shifts FOR SELECT TO authenticated
  USING (public.is_restaurant_owner(restaurant_id));
CREATE POLICY shifts_own_read ON public.shifts FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY shifts_own_insert ON public.shifts FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_restaurant_member(restaurant_id));
CREATE POLICY shifts_own_update ON public.shifts FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND public.is_restaurant_member(restaurant_id));

-- Restaurant row: owner or waiter may read (waiter needs name/currency).
DROP POLICY IF EXISTS restaurant_owner_select ON public.restaurants;
CREATE POLICY restaurant_member_select ON public.restaurants FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR public.is_restaurant_waiter(id));

-- Menu: owner or waiter full edit; public available-only policy stays.
DROP POLICY IF EXISTS menu_owner ON public.menu_products;
CREATE POLICY menu_member_all ON public.menu_products FOR ALL TO authenticated
  USING (public.is_restaurant_member(restaurant_id))
  WITH CHECK (public.is_restaurant_member(restaurant_id));

-- Orders: customer reads own; owner/waiter read + update status.
-- (Column grant UPDATE(status) for authenticated already applies.)
DROP POLICY IF EXISTS orders_read ON public.orders;
CREATE POLICY orders_read ON public.orders FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_restaurant_member(restaurant_id));
DROP POLICY IF EXISTS orders_update ON public.orders;
CREATE POLICY orders_update ON public.orders FOR UPDATE TO authenticated
  USING (public.is_restaurant_member(restaurant_id))
  WITH CHECK (public.is_restaurant_member(restaurant_id));

-- Menu images: waiter may upload/edit like owner.
DROP POLICY IF EXISTS menu_images_owner_select ON storage.objects;
DROP POLICY IF EXISTS menu_images_owner_insert ON storage.objects;
DROP POLICY IF EXISTS menu_images_owner_update ON storage.objects;
DROP POLICY IF EXISTS menu_images_owner_delete ON storage.objects;
CREATE POLICY menu_images_member_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'menu-images' AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY menu_images_member_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'menu-images' AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY menu_images_member_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'menu-images' AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid))
  WITH CHECK (bucket_id = 'menu-images' AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY menu_images_member_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'menu-images' AND public.is_restaurant_member(((storage.foldername(name))[1])::uuid));

-- Open a shift (member only, one open at a time enforced by index).
CREATE OR REPLACE FUNCTION public.open_shift(rid uuid, opening numeric DEFAULT 0)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sid uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_member(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF opening IS NULL OR opening < 0 OR opening > 1000000 THEN RAISE EXCEPTION 'Invalid opening cash'; END IF;
  INSERT INTO public.shifts(restaurant_id, user_id, opening_cash)
  VALUES (rid, auth.uid(), opening)
  RETURNING id INTO sid;
  RETURN sid;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'You already have an open shift. Close it first.';
END $$;
REVOKE ALL ON FUNCTION public.open_shift(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_shift(uuid, numeric) TO authenticated;

-- Close a shift: server computes order count and expected cash
-- (opening cash + cash POS sales on this shift). Card sales are counted
-- in order_count/total reporting in the app, not in expected cash.
CREATE OR REPLACE FUNCTION public.close_shift(sid uuid, closing numeric, shift_notes text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.shifts; cnt integer; cash_total numeric;
BEGIN
  SELECT * INTO s FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND OR s.status <> 'open' THEN RAISE EXCEPTION 'Shift is not open'; END IF;
  IF s.user_id <> auth.uid() AND NOT public.is_restaurant_owner(s.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF closing IS NULL OR closing < 0 OR closing > 1000000 THEN RAISE EXCEPTION 'Invalid closing cash'; END IF;
  SELECT count(*), coalesce(sum(total) FILTER (WHERE payment_method = 'cash'), 0)
    INTO cnt, cash_total
    FROM public.orders
   WHERE shift_id = sid AND status = 'Completed';
  UPDATE public.shifts
     SET status = 'closed', closed_at = now(), closing_cash = closing,
         order_count = cnt, expected_total = s.opening_cash + cash_total,
         notes = left(coalesce(shift_notes, ''), 1000)
   WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.close_shift(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_shift(uuid, numeric, text) TO authenticated;

-- POS sale: member only, requires their own open shift, prices from DB,
-- order is Completed immediately and linked to the shift.
CREATE OR REPLACE FUNCTION public.place_pos_order(
  rid uuid, cart jsonb, table_label text, customer_label text,
  payment text, sid uuid
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb; p public.menu_products; q integer;
        total_price numeric := 0; verified jsonb := '[]'; order_number bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_member(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF payment NOT IN ('cash','card') THEN RAISE EXCEPTION 'Choose cash or card'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shifts
                  WHERE id = sid AND restaurant_id = rid
                    AND user_id = auth.uid() AND status = 'open') THEN
    RAISE EXCEPTION 'Open your shift first';
  END IF;
  IF cart IS NULL OR jsonb_typeof(cart) <> 'array'
     OR jsonb_array_length(cart) NOT BETWEEN 1 AND 50
     OR length(coalesce(table_label,'')) > 40
     OR length(coalesce(customer_label,'')) > 100 THEN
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
