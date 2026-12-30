-- Offline shift open/close sync (2026-12-30).
-- Client generates the shift UUID offline; it becomes shifts.id, so queued
-- sales/close referencing it sync unchanged. Open/close are idempotent:
-- re-syncing the same shift id returns/keeps the existing row.
-- opened_at/closed_at from the device are clamped to [now-30d, now+5min].

DROP FUNCTION IF EXISTS public.open_shift(uuid, numeric);
DROP FUNCTION IF EXISTS public.waiter_open_shift(text, numeric);
DROP FUNCTION IF EXISTS public.close_shift(uuid, numeric, text);
DROP FUNCTION IF EXISTS public.waiter_close_shift(text, uuid, numeric, text);

CREATE OR REPLACE FUNCTION public.open_shift(
  rid uuid, opening numeric DEFAULT 0, sid uuid DEFAULT NULL,
  opened timestamptz DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE existing public.shifts; other_open boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_restaurant_member(rid) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF opening IS NULL OR opening < 0 OR opening > 1000000 THEN
    RAISE EXCEPTION 'Invalid opening cash';
  END IF;
  IF sid IS NOT NULL THEN
    SELECT * INTO existing FROM public.shifts WHERE id = sid;
    IF FOUND THEN
      IF existing.restaurant_id = rid AND existing.user_id = auth.uid() THEN
        RETURN sid; -- duplicate sync, already created
      END IF;
      RAISE EXCEPTION 'Shift id already used';
    END IF;
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.shifts
    WHERE restaurant_id = rid AND user_id = auth.uid() AND status = 'open')
    INTO other_open;
  IF other_open AND sid IS NULL THEN
    RAISE EXCEPTION 'You already have an open shift. Close it first.';
  END IF;
  -- Offline shift synced while another shift is open: record it closed
  -- (opening = expected) so its queued sales still land on it; the queued
  -- close then sets the real counted cash.
  INSERT INTO public.shifts(id, restaurant_id, user_id, opening_cash, opened_at,
                            status, closed_at, closing_cash, expected_total, notes)
  VALUES (coalesce(sid, gen_random_uuid()), rid, auth.uid(), opening,
          least(greatest(coalesce(opened, now()), now() - interval '30 days'),
                now() + interval '5 minutes'),
          CASE WHEN other_open THEN 'closed' ELSE 'open' END,
          CASE WHEN other_open THEN now() END,
          CASE WHEN other_open THEN opening END,
          CASE WHEN other_open THEN opening END,
          CASE WHEN other_open THEN 'Offline shift synced after another shift opened' ELSE '' END)
  RETURNING id INTO sid;
  RETURN sid;
EXCEPTION WHEN unique_violation THEN
  IF sid IS NOT NULL AND EXISTS (SELECT 1 FROM public.shifts
      WHERE id = sid AND restaurant_id = rid AND user_id = auth.uid()) THEN
    RETURN sid;
  END IF;
  RAISE EXCEPTION 'You already have an open shift. Close it first.';
END $$;
REVOKE ALL ON FUNCTION public.open_shift(uuid, numeric, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_shift(uuid, numeric, uuid, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.waiter_open_shift(
  session_hash text, opening numeric DEFAULT 0, sid uuid DEFAULT NULL,
  opened timestamptz DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; existing public.shifts; other_open boolean;
BEGIN
  s := public.waiter_device_staff(session_hash);
  IF opening IS NULL OR opening < 0 OR opening > 1000000 THEN
    RAISE EXCEPTION 'Invalid opening cash';
  END IF;
  IF sid IS NOT NULL THEN
    SELECT * INTO existing FROM public.shifts WHERE id = sid;
    IF FOUND THEN
      IF existing.restaurant_id = s.restaurant_id AND existing.staff_id = s.id THEN
        RETURN sid;
      END IF;
      RAISE EXCEPTION 'Shift id already used';
    END IF;
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.shifts
    WHERE restaurant_id = s.restaurant_id AND staff_id = s.id AND status = 'open')
    INTO other_open;
  IF other_open AND sid IS NULL THEN
    RAISE EXCEPTION 'You already have an open shift. Close it first.';
  END IF;
  INSERT INTO public.shifts(id, restaurant_id, user_id, staff_id, opening_cash,
                            opened_at, status, closed_at, closing_cash,
                            expected_total, notes)
  VALUES (coalesce(sid, gen_random_uuid()), s.restaurant_id, NULL, s.id, opening,
          least(greatest(coalesce(opened, now()), now() - interval '30 days'),
                now() + interval '5 minutes'),
          CASE WHEN other_open THEN 'closed' ELSE 'open' END,
          CASE WHEN other_open THEN now() END,
          CASE WHEN other_open THEN opening END,
          CASE WHEN other_open THEN opening END,
          CASE WHEN other_open THEN 'Offline shift synced after another shift opened' ELSE '' END)
  RETURNING id INTO sid;
  RETURN sid;
EXCEPTION WHEN unique_violation THEN
  IF sid IS NOT NULL AND EXISTS (SELECT 1 FROM public.shifts
      WHERE id = sid AND restaurant_id = s.restaurant_id AND staff_id = s.id) THEN
    RETURN sid;
  END IF;
  RAISE EXCEPTION 'You already have an open shift. Close it first.';
END $$;
REVOKE ALL ON FUNCTION public.waiter_open_shift(text, numeric, uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_open_shift(text, numeric, uuid, timestamptz) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.close_shift(
  sid uuid, closing numeric, shift_notes text DEFAULT '',
  closed timestamptz DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sh public.shifts; cnt integer; cash_total numeric; cash_refunds numeric;
BEGIN
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift is not open'; END IF;
  IF (sh.user_id IS NULL OR sh.user_id <> auth.uid())
     AND NOT public.is_restaurant_owner(sh.restaurant_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF closing IS NULL OR closing < 0 OR closing > 1000000 THEN
    RAISE EXCEPTION 'Invalid closing cash';
  END IF;
  IF sh.status = 'closed' THEN
    -- Duplicate sync: keep first close, unless this is the offline-conflict
    -- placeholder and the real counted cash is now arriving.
    IF sh.notes = 'Offline shift synced after another shift opened' THEN
      UPDATE public.shifts SET closing_cash = closing,
        notes = left(coalesce(shift_notes, ''), 1000),
        closed_at = least(greatest(coalesce(closed, sh.closed_at),
                          sh.opened_at), now() + interval '5 minutes')
      WHERE id = sid;
    END IF;
    RETURN;
  END IF;
  SELECT count(*), coalesce(sum(total) FILTER (WHERE payment_method = 'cash'), 0)
    INTO cnt, cash_total FROM public.orders
   WHERE shift_id = sid AND status = 'Completed';
  SELECT coalesce(sum(amount), 0) INTO cash_refunds FROM public.refunds
   WHERE shift_id = sid AND payment_method = 'cash';
  UPDATE public.shifts SET status = 'closed',
    closed_at = least(greatest(coalesce(closed, now()), sh.opened_at),
                      now() + interval '5 minutes'),
    closing_cash = closing, order_count = cnt,
    expected_total = sh.opening_cash + cash_total - cash_refunds,
    notes = left(coalesce(shift_notes, ''), 1000)
  WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.close_shift(uuid, numeric, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_shift(uuid, numeric, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.waiter_close_shift(
  session_hash text, sid uuid, closing numeric, shift_notes text DEFAULT '',
  closed timestamptz DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.restaurant_staff; sh public.shifts;
        cnt integer; cash_total numeric; cash_refunds numeric;
BEGIN
  s := public.waiter_device_staff(session_hash);
  SELECT * INTO sh FROM public.shifts WHERE id = sid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift is not open'; END IF;
  IF sh.staff_id IS DISTINCT FROM s.id THEN RAISE EXCEPTION 'Not your shift'; END IF;
  IF closing IS NULL OR closing < 0 OR closing > 1000000 THEN
    RAISE EXCEPTION 'Invalid closing cash';
  END IF;
  IF sh.status = 'closed' THEN
    IF sh.notes = 'Offline shift synced after another shift opened' THEN
      UPDATE public.shifts SET closing_cash = closing,
        notes = left(coalesce(shift_notes, ''), 1000),
        closed_at = least(greatest(coalesce(closed, sh.closed_at),
                          sh.opened_at), now() + interval '5 minutes')
      WHERE id = sid;
    END IF;
    RETURN;
  END IF;
  SELECT count(*), coalesce(sum(total) FILTER (WHERE payment_method = 'cash'), 0)
    INTO cnt, cash_total FROM public.orders
   WHERE shift_id = sid AND status = 'Completed';
  SELECT coalesce(sum(amount), 0) INTO cash_refunds FROM public.refunds
   WHERE shift_id = sid AND payment_method = 'cash';
  UPDATE public.shifts SET status = 'closed',
    closed_at = least(greatest(coalesce(closed, now()), sh.opened_at),
                      now() + interval '5 minutes'),
    closing_cash = closing, order_count = cnt,
    expected_total = sh.opening_cash + cash_total - cash_refunds,
    notes = left(coalesce(shift_notes, ''), 1000)
  WHERE id = sid;
END $$;
REVOKE ALL ON FUNCTION public.waiter_close_shift(text, uuid, numeric, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.waiter_close_shift(text, uuid, numeric, text, timestamptz) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
