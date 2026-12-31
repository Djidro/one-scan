-- Guest/customer orders were saved with shift_id NULL, so shift sales missed them.
-- The insert guard now also assigns the open shift (latest opened_at, then id).
-- A non-null shift_id is never changed. No backfill. Idempotent.
CREATE OR REPLACE FUNCTION public.orders_shift_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.shift_id IS NULL THEN
    SELECT s.id INTO NEW.shift_id FROM public.shifts s
     WHERE s.restaurant_id = NEW.restaurant_id AND s.status = 'open'
     ORDER BY s.opened_at DESC, s.id DESC
     LIMIT 1
     FOR SHARE; -- a concurrent close waits for this insert
    IF NEW.shift_id IS NULL THEN
      RAISE EXCEPTION 'Cafe is closed. Orders open when staff open the shift.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS orders_shift_guard ON public.orders;
CREATE TRIGGER orders_shift_guard BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_shift_guard();
