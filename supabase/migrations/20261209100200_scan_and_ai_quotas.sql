-- Scan abuse protection and AI quota accounting. All objects are service_role only
-- (called from Edge Functions); anon/authenticated have no access.

CREATE TABLE public.scan_rate_limits(
  ip_hash text NOT NULL, restaurant_id uuid NOT NULL,
  hour timestamptz NOT NULL DEFAULT date_trunc('hour', now()),
  count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (ip_hash, restaurant_id, hour));
ALTER TABLE public.scan_rate_limits ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.scan_rate_limits TO service_role;

CREATE FUNCTION public.consume_scan_quota(p_ip_hash text, p_restaurant uuid, p_limit integer DEFAULT 120)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  INSERT INTO public.scan_rate_limits(ip_hash, restaurant_id) VALUES (p_ip_hash, p_restaurant)
    ON CONFLICT (ip_hash, restaurant_id, hour) DO UPDATE SET count = scan_rate_limits.count + 1
    RETURNING count INTO n;
  RETURN n <= p_limit;
END $$;
REVOKE ALL ON FUNCTION public.consume_scan_quota(text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_scan_quota(text, uuid, integer) TO service_role;

CREATE TABLE public.ai_usage(
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'utc')::date,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (day, restaurant_id));
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.ai_usage TO service_role;

-- Protects the shared Gemini free-tier quota. Returns 'ok', 'restaurant' or 'global'.
CREATE FUNCTION public.consume_ai_quota(p_restaurant uuid, p_restaurant_limit integer, p_global_limit integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d date := (now() AT TIME ZONE 'utc')::date; g bigint; n integer;
BEGIN
  SELECT coalesce(sum(u.count), 0) INTO g FROM public.ai_usage u WHERE u.day = d;
  IF g >= p_global_limit THEN RETURN 'global'; END IF;
  INSERT INTO public.ai_usage(day, restaurant_id) VALUES (d, p_restaurant)
    ON CONFLICT (day, restaurant_id) DO UPDATE SET count = ai_usage.count + 1
    RETURNING count INTO n;
  IF n > p_restaurant_limit THEN RETURN 'restaurant'; END IF;
  RETURN 'ok';
END $$;
REVOKE ALL ON FUNCTION public.consume_ai_quota(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(uuid, integer, integer) TO service_role;

-- record_qr_scan is now callable only by the qr-scan Edge Function (server-issued session ids).
REVOKE ALL ON FUNCTION public.record_qr_scan(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_qr_scan(uuid, uuid, uuid) TO service_role;

-- Housekeeping (pg_cron was enabled in migration 0002).
SELECT cron.schedule('one-scan-purge-counters', '17 3 * * *',
  $$DELETE FROM public.scan_rate_limits WHERE hour < now() - interval '2 days';
    DELETE FROM public.request_limits WHERE hour < now() - interval '2 days';
    DELETE FROM public.ai_usage WHERE day < (now() AT TIME ZONE 'utc')::date - 90;$$);
