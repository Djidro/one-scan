-- Least-privilege table/function grants.
-- Supabase grants ALL on new public tables and EXECUTE on new functions to anon/authenticated
-- by default, so RLS would be the only barrier. Reset to exactly what the app uses
-- (mirrors the intent of migrations 0000-0004), so a missing/incorrect policy cannot expose data.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Future objects created by this role are not auto-exposed; each migration must GRANT explicitly.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- Public (guest) reads: menu only. Restaurants/QR codes are reached via restricted RPCs.
GRANT SELECT ON public.menu_products TO anon;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.restaurants TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.menu_products TO authenticated;
GRANT SELECT ON public.customers TO authenticated;
GRANT UPDATE (full_name, phone, birthday, marketing_consent) ON public.customers TO authenticated;
GRANT SELECT ON public.rewards TO authenticated;
GRANT SELECT ON public.orders TO authenticated;
GRANT UPDATE (status) ON public.orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.qr_codes TO authenticated;
GRANT SELECT, INSERT ON public.feedback TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.campaigns TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workflows TO authenticated;
GRANT SELECT ON public.message_logs TO authenticated;
GRANT SELECT, INSERT ON public.referrals TO authenticated;
GRANT SELECT ON public.qr_scans TO authenticated;
GRANT SELECT ON public.referral_conversions TO authenticated;
GRANT SELECT ON public.automation_jobs TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
-- Assistant history is written only by the Edge Function (service role), so users cannot forge assistant turns.
GRANT SELECT, DELETE ON public.assistant_messages TO authenticated;
-- request_limits: no client access at all.

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Customer-facing RPCs
GRANT EXECUTE ON FUNCTION public.get_public_restaurant(text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_qr_table_label(uuid, uuid) TO anon, authenticated;
-- Signed-in RPCs (each re-checks auth.uid()/ownership internally)
GRANT EXECUTE ON FUNCTION public.consume_request(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_reward(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_order_reward(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_reward(uuid, uuid, text, text, integer, text, numeric, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_loyalty(uuid, text, text, text, date, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_campaign(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_loyalty_jobs(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retry_loyalty_job(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_customer_data(uuid) TO authenticated;
-- record_qr_scan(uuid,uuid,uuid): service_role only (called by the qr-scan Edge Function).
