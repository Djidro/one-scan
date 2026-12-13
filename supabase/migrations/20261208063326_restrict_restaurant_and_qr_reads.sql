DROP POLICY IF EXISTS restaurant_public ON public.restaurants;
CREATE POLICY restaurant_owner_select ON public.restaurants FOR SELECT TO authenticated USING (owner_id = auth.uid());
REVOKE SELECT ON public.restaurants FROM anon;
DROP POLICY IF EXISTS qr_public ON public.qr_codes;
REVOKE SELECT ON public.qr_codes FROM anon;

CREATE OR REPLACE FUNCTION public.get_public_restaurant(restaurant_slug text DEFAULT NULL, rid uuid DEFAULT NULL)
RETURNS TABLE (id uuid, name text, slug text, currency text, address text, welcome_title text, reward_days integer, review_url text, opening_hours text, phone text, privacy_policy text, terms text, assistant_enabled boolean, referral_minimum numeric, referral_days integer, referral_max integer, language text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
 SELECT r.id, r.name, r.slug, r.currency, r.address, r.welcome_title, r.reward_days, r.review_url, r.opening_hours, r.phone, r.privacy_policy, r.terms, r.assistant_enabled, r.referral_minimum, r.referral_days, r.referral_max, r.language
 FROM public.restaurants r
 WHERE CASE WHEN restaurant_slug IS NOT NULL THEN r.slug = restaurant_slug ELSE rid IS NOT NULL AND r.id = rid END
 LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_restaurant(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_restaurant(text, uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.get_public_restaurant(text, uuid) IS 'Single-restaurant customer-facing projection. Business contact phone is intentionally displayed on the existing public menu. Never expose ownership or private configuration here.';

CREATE OR REPLACE FUNCTION public.get_qr_table_label(rid uuid, qid uuid DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
 SELECT coalesce((SELECT q.table_label FROM public.qr_codes q WHERE q.restaurant_id = rid AND q.active AND (qid IS NULL OR q.id = qid) ORDER BY q.created_at LIMIT 1), 'Collection');
$$;
REVOKE ALL ON FUNCTION public.get_qr_table_label(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_qr_table_label(uuid, uuid) TO anon, authenticated, service_role;