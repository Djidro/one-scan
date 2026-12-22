-- StampFlow QR table order acceptance + customer countdown.
-- Waiter/owner accepts a Pending order and chooses prep minutes; the customer
-- sees a live countdown to ready_at. Depends on 20261223010000 (staff roles).

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS prep_minutes integer
    CHECK (prep_minutes IS NULL OR prep_minutes BETWEEN 1 AND 120),
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS ready_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS orders_ready_idx
  ON public.orders(restaurant_id, status, ready_at);

-- Accept a Pending order: member (owner or waiter) only.
-- Sets Preparing + prep_minutes + accepted_at + ready_at + accepted_by atomically.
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
  IF o.status <> 'Pending' THEN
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

-- Customer-safe order status for the countdown screen.
-- Exact order uuid is unguessable; returns no customer PII, items or user ids.
CREATE OR REPLACE FUNCTION public.get_order_status(order_id uuid)
RETURNS TABLE (
  number bigint,
  status text,
  prep_minutes integer,
  accepted_at timestamptz,
  ready_at timestamptz,
  table_number text,
  total numeric,
  restaurant_name text,
  currency text,
  created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.number, o.status, o.prep_minutes, o.accepted_at, o.ready_at,
         o.table_number, o.total, r.name, r.currency, o.created_at
    FROM public.orders o
    JOIN public.restaurants r ON r.id = o.restaurant_id
   WHERE o.id = order_id;
$$;
REVOKE ALL ON FUNCTION public.get_order_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_status(uuid) TO anon, authenticated, service_role;

-- Waiter menu permissions at RLS level: waiter may only toggle availability.
-- Owner keeps full menu edit. A trigger blocks waiter changes to any other
-- menu_products column (and waiter insert/delete via policies below).
CREATE OR REPLACE FUNCTION public.guard_waiter_menu_edit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_restaurant_owner(OLD.restaurant_id) THEN RETURN NEW; END IF;
  IF public.is_restaurant_waiter(OLD.restaurant_id) THEN
    IF NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id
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

DROP TRIGGER IF EXISTS menu_waiter_guard ON public.menu_products;
CREATE TRIGGER menu_waiter_guard
  BEFORE UPDATE ON public.menu_products
  FOR EACH ROW EXECUTE FUNCTION public.guard_waiter_menu_edit();

-- Split menu policies: owner full, waiter select + availability update only.
DROP POLICY IF EXISTS menu_member_all ON public.menu_products;
DROP POLICY IF EXISTS menu_owner_all ON public.menu_products;
DROP POLICY IF EXISTS menu_waiter_select ON public.menu_products;
DROP POLICY IF EXISTS menu_waiter_update ON public.menu_products;
CREATE POLICY menu_owner_all ON public.menu_products FOR ALL TO authenticated
  USING (public.is_restaurant_owner(restaurant_id))
  WITH CHECK (public.is_restaurant_owner(restaurant_id));
CREATE POLICY menu_waiter_select ON public.menu_products FOR SELECT TO authenticated
  USING (public.is_restaurant_waiter(restaurant_id));
CREATE POLICY menu_waiter_update ON public.menu_products FOR UPDATE TO authenticated
  USING (public.is_restaurant_waiter(restaurant_id))
  WITH CHECK (public.is_restaurant_waiter(restaurant_id));
-- Public available-only menu policy (menu_public_available) is unchanged.

-- Menu images: owner only (waiter cannot change images).
DROP POLICY IF EXISTS menu_images_member_select ON storage.objects;
DROP POLICY IF EXISTS menu_images_member_insert ON storage.objects;
DROP POLICY IF EXISTS menu_images_member_update ON storage.objects;
DROP POLICY IF EXISTS menu_images_member_delete ON storage.objects;
CREATE POLICY menu_images_owner_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'menu-images' AND public.is_restaurant_owner(((storage.foldername(name))[1])::uuid));
CREATE POLICY menu_images_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'menu-images' AND public.is_restaurant_owner(((storage.foldername(name))[1])::uuid));
CREATE POLICY menu_images_owner_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'menu-images' AND public.is_restaurant_owner(((storage.foldername(name))[1])::uuid))
  WITH CHECK (bucket_id = 'menu-images' AND public.is_restaurant_owner(((storage.foldername(name))[1])::uuid));
CREATE POLICY menu_images_owner_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'menu-images' AND public.is_restaurant_owner(((storage.foldername(name))[1])::uuid));
