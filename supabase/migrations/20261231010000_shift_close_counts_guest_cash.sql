-- Guest pay-at-counter orders have payment_method NULL, so close_shift left them
-- out of expected cash. A Completed order with no payment_method now counts as
-- cash. Card orders and refunds are unchanged. No backfill: shifts already
-- closed keep their stored expected_total. Idempotent.
-- Drop pre-offline-sync overloads if live still has them (repo 20261230110000
-- intended this): otherwise 4-arg calls stay on the old body / ambiguous.
DROP FUNCTION IF EXISTS public.close_shift(uuid, numeric, text);
DROP FUNCTION IF EXISTS public.waiter_close_shift(text, uuid, numeric, text);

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
  SELECT count(*), coalesce(sum(total) FILTER (WHERE coalesce(payment_method, 'cash') = 'cash'), 0)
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
  SELECT count(*), coalesce(sum(total) FILTER (WHERE coalesce(payment_method, 'cash') = 'cash'), 0)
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
