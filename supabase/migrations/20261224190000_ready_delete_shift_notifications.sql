-- StampFlow 2026-12-24: Ready status persistence, owner delete restaurant,
-- shift-closed order blocking.
-- Root cause of "Ready reverts": the UI updated optimistically and a
-- failed/stale workspace refetch (every 3s) restored the old Preparing
-- status, so a server-side failure looked like success then reverted.
-- Status changes now go through RPCs that RETURN the saved status; the
-- client verifies it and rolls back + shows the error on failure.

-- 1) Open-shift helper -------------------------------------------------
CREATE OR REPLACE FUNCTION public.restaurant_shift_open(rid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.shifts s
                 WHERE s.restaurant_id = rid AND s.status = 'open');
$$;
REVOKE ALL ON FUNCTION public.restaurant_shift_open(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_shift_open(uuid) TO anon, authenticated;

-- 2) Customer/guest orders blocked while shift closed ------------------
-- POS sales carry shift_id (already validated open); customer and guest
-- orders have shift_id NULL and require some open shift in the cafe.
CREATE OR REPLACE FUNCTION public.orders_shift_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.shift_id IS NULL AND NOT public.restaurant_shift_open(NEW.restaurant_id) THEN
    RAISE EXCEPTION 'Cafe is closed. Orders open when staff open the shift.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_shift_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS orders_shift_guard ON public.orders;
CREATE TRIGGER orders_shift_guard BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_shift_guard();

-- Accepting (Pending -> Preparing) is order processing: needs open shift.
-- Ready/Completed/Cancelled stay allowed so existing orders can finish.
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
  IF NEW.status = 'Preparing' AND NOT public.restaurant_shift_open(NEW.restaurant_id) THEN
    RAISE EXCEPTION 'Shift is closed. Open the shift to accept orders.';
  END IF;
  IF NEW.status = 'Completed' THEN NEW.completed_at = now(); END IF;
  INSERT INTO public.audit_logs(restaurant_id, actor_id, action, record_id)
  VALUES (NEW.restaurant_id, auth.uid(), 'Order status: ' || NEW.status, NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.order_status_guard() FROM PUBLIC, anon, authenticated;

-- 3) Verified status update RPCs (return saved status) ------------------
CREATE OR REPLACE FUNCTION public.update_order_status(oid uuid, new_status text, cancel_reason text DEFAULT '')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_variable
DECLARE o public.orders; v_reason text := trim(coalesce(cancel_reason, '')); v_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF new_status NOT IN ('Ready', 'Completed', 'Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO o FROM public.orders AS ord WHERE ord.id = oid FOR UPDATE;
  IF NOT FOUND OR NOT public.is_restaurant_member(o.restaurant_id) THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF new_status = 'Cancelled' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
  UPDATE public.orders AS ord SET status = new_status,
    cancel_reason = CASE WHEN new_status = 'Cancelled' THEN left(v_reason, 300) ELSE ord.cancel_reason END,
    cancelled_at = CASE WHEN new_status = 'Cancelled' THEN now() ELSE ord.cancelled_at END
  WHERE ord.id = oid RETURNING ord.status INTO v_status;
  IF v_status IS DISTINCT FROM new_status THEN RAISE EXCEPTION 'Order status was not saved'; END IF;
  RETURN v_status;
END $$;
REVOKE ALL ON FUNCTION public.update_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text) TO authenticated;

DROP FUNCTION IF EXISTS public.waiter_update_order_status(text, uuid, text, text);
CREATE FUNCTION public.waiter_update_order_status(session_hash text, oid uuid, new_status text, cancel_reason text DEFAULT '')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_variable
DECLARE s public.restaurant_staff; o public.orders; v_reason text := trim(coalesce(cancel_reason, '')); v_status text;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF new_status NOT IN ('Ready', 'Completed', 'Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO o FROM public.orders AS ord WHERE ord.id = oid FOR UPDATE;
  IF NOT FOUND OR o.restaurant_id <> s.restaurant_id THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF new_status = 'Cancelled' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Write a cancel reason'; END IF;
  UPDATE public.orders AS ord SET status = new_status,
    cancel_reason = CASE WHEN new_status = 'Cancelled' THEN left(v_reason, 300) ELSE ord.cancel_reason END,
    cancelled_at = CASE WHEN new_status = 'Cancelled' THEN now() ELSE ord.cancelled_at END
  WHERE ord.id = oid RETURNING ord.status INTO v_status;
  IF v_status IS DISTINCT FROM new_status THEN RAISE EXCEPTION 'Order status was not saved'; END IF;
  RETURN v_status;
END $$;
REVOKE ALL ON FUNCTION public.waiter_update_order_status(text, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_update_order_status(text, uuid, text, text) TO anon, authenticated;

-- 4) Public menu exposes shift_open so customers see Closed -------------
DROP FUNCTION IF EXISTS public.get_public_restaurant(text, uuid);
CREATE FUNCTION public.get_public_restaurant(restaurant_slug text DEFAULT NULL, rid uuid DEFAULT NULL)
RETURNS TABLE (id uuid, name text, slug text, currency text, address text, welcome_title text, reward_days integer, review_url text, opening_hours text, phone text, privacy_policy text, terms text, assistant_enabled boolean, referral_minimum numeric, referral_days integer, referral_max integer, language text, shift_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.id, r.name, r.slug, r.currency, r.address, r.welcome_title, r.reward_days, r.review_url, r.opening_hours, r.phone, r.privacy_policy, r.terms, r.assistant_enabled, r.referral_minimum, r.referral_days, r.referral_max, r.language,
         public.restaurant_shift_open(r.id)
  FROM public.restaurants r
  WHERE CASE WHEN restaurant_slug IS NOT NULL THEN r.slug = restaurant_slug ELSE rid IS NOT NULL AND r.id = rid END
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_restaurant(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_restaurant(text, uuid) TO anon, authenticated, service_role;

-- 5) Owner deletes own restaurant + all related data -------------------
-- Owner-only, exact cafe-name confirmation checked server-side. Deletes
-- every public table row carrying restaurant_id (menus, orders, staff,
-- shifts, customers, rewards, QR, campaigns, logs, ...), menu images in
-- storage, then the restaurant row. Auth user accounts are NOT deleted.
CREATE OR REPLACE FUNCTION public.delete_restaurant(rid uuid, confirm_name text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.restaurants; t text; pass integer; remaining bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  SELECT * INTO r FROM public.restaurants WHERE id = rid FOR UPDATE;
  IF NOT FOUND OR r.owner_id <> auth.uid() THEN RAISE EXCEPTION 'Only the cafe owner can delete this cafe'; END IF;
  IF trim(coalesce(confirm_name, '')) <> r.name THEN
    RAISE EXCEPTION 'Type the cafe name exactly to delete it';
  END IF;
  -- Menu images for this cafe.
  DELETE FROM storage.objects
   WHERE bucket_id = 'menu-images' AND (storage.foldername(name))[1] = rid::text;
  -- Repeated passes so FK order never leaves orphans.
  FOR pass IN 1..12 LOOP
    remaining := 0;
    FOR t IN
      SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables tb
        ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
       AND tb.table_type = 'BASE TABLE'
      WHERE c.table_schema = 'public' AND c.column_name = 'restaurant_id'
        AND c.table_name <> 'restaurants'
    LOOP
      BEGIN
        EXECUTE format('DELETE FROM public.%I WHERE restaurant_id = $1', t) USING rid;
      EXCEPTION WHEN foreign_key_violation THEN
        remaining := remaining + 1;
      END;
    END LOOP;
    EXIT WHEN remaining = 0;
  END LOOP;
  IF remaining > 0 THEN RAISE EXCEPTION 'Cafe data could not be fully deleted'; END IF;
  DELETE FROM public.restaurants WHERE id = rid;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.delete_restaurant(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_restaurant(uuid, text) TO authenticated;
