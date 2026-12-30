-- Re-assert Ready/shift guards (2026-12-30 live test: Ready reverted,
-- open shift failed, guest order accepted with no open shift).
-- Idempotent; tables/columns proven live. No data deleted.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS shift_id uuid,
  ADD COLUMN IF NOT EXISTS prep_minutes integer,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS ready_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

CREATE OR REPLACE FUNCTION public.restaurant_shift_open(rid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.shifts s
                 WHERE s.restaurant_id = rid AND s.status = 'open');
$$;
REVOKE ALL ON FUNCTION public.restaurant_shift_open(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_shift_open(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.orders_shift_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.shift_id IS NULL AND NOT public.restaurant_shift_open(NEW.restaurant_id) THEN
    RAISE EXCEPTION 'Cafe is closed. Orders open when staff open the shift.';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.order_status_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF OLD.status IN ('Completed','Cancelled') THEN
    RAISE EXCEPTION 'Final orders cannot be reopened';
  END IF;
  IF NOT (
    (OLD.status IN ('Pending','Confirmed') AND NEW.status = 'Cancelled')
    OR (OLD.status IN ('Pending','Confirmed') AND NEW.status = 'Preparing'
        AND NEW.prep_minutes IS NOT NULL AND NEW.accepted_at IS NOT NULL
        AND NEW.ready_at IS NOT NULL)
    OR (OLD.status = 'Preparing' AND NEW.status IN ('Ready','Cancelled'))
    OR (OLD.status = 'Ready' AND NEW.status IN ('Completed','Cancelled'))
  ) THEN
    RAISE EXCEPTION 'Order cannot move from % to %', OLD.status, NEW.status;
  END IF;
  IF NEW.status = 'Preparing' AND NOT public.restaurant_shift_open(NEW.restaurant_id) THEN
    RAISE EXCEPTION 'Shift is closed. Open the shift to accept orders.';
  END IF;
  IF NEW.status = 'Completed' THEN NEW.completed_at = now(); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS orders_shift_guard ON public.orders;
CREATE TRIGGER orders_shift_guard BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_shift_guard();
DROP TRIGGER IF EXISTS order_status_guard ON public.orders;
CREATE TRIGGER order_status_guard BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.order_status_guard();

CREATE OR REPLACE FUNCTION public.update_order_status(oid uuid, new_status text, cancel_reason text DEFAULT '')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_variable
DECLARE o record; v_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF new_status NOT IN ('Ready','Completed','Cancelled') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO o FROM public.orders AS ord WHERE ord.id = oid FOR UPDATE;
  IF NOT FOUND OR NOT public.is_restaurant_member(o.restaurant_id) THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF new_status = 'Cancelled' AND length(trim(coalesce(cancel_reason,''))) < 3 THEN
    RAISE EXCEPTION 'Write a cancel reason';
  END IF;
  UPDATE public.orders AS ord SET status = new_status,
    cancel_reason = CASE WHEN new_status = 'Cancelled' THEN left(trim(cancel_reason),300) ELSE ord.cancel_reason END,
    cancelled_at = CASE WHEN new_status = 'Cancelled' THEN now() ELSE ord.cancelled_at END
  WHERE ord.id = oid RETURNING ord.status INTO v_status;
  IF v_status IS DISTINCT FROM new_status THEN RAISE EXCEPTION 'Order status was not saved'; END IF;
  RETURN v_status;
END $$;
REVOKE ALL ON FUNCTION public.update_order_status(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid,text,text) TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.shifts TO authenticated;
NOTIFY pgrst, 'reload schema';
