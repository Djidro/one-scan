-- StampFlow fix: a plain menu visit (no qr id) must not be counted as a scan
-- of the cafe's first QR code, nor return that QR's table label (the customer
-- page then showed/ordered for the wrong table). Only an exact, active QR id
-- records a scan and yields its label; anything else is "Collection".
-- Client already skips the call without a qr id; this fixes the server too.

CREATE OR REPLACE FUNCTION public.record_qr_scan(rid uuid, qid uuid DEFAULT NULL, session_id uuid DEFAULT gen_random_uuid())
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.qr_codes; n integer;
BEGIN
  IF qid IS NULL THEN RETURN 'Collection'; END IF;
  SELECT * INTO q FROM public.qr_codes
    WHERE restaurant_id = rid AND active AND id = qid;
  IF NOT FOUND THEN RETURN 'Collection'; END IF;
  INSERT INTO public.qr_scans(restaurant_id, qr_id, session_key)
    VALUES (rid, q.id, session_id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 1 THEN UPDATE public.qr_codes SET scans = scans + 1 WHERE id = q.id; END IF;
  RETURN q.table_label;
END $$;

CREATE OR REPLACE FUNCTION public.get_qr_table_label(rid uuid, qid uuid DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT q.table_label FROM public.qr_codes q
      WHERE q.restaurant_id = rid AND q.active AND qid IS NOT NULL AND q.id = qid),
    'Collection');
$$;
