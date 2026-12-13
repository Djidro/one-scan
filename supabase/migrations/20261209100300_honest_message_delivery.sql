-- Honest message delivery. Nothing is reported as sent unless a real provider sent it.
--  * Internal channel  -> shown inside the customer's account: status 'In-app'.
--  * Email / WhatsApp  -> 'Not sent' while automation is disabled (default). When an operator
--    enables a provider (app_settings + Edge Function secrets) those jobs stay 'Queued' for the
--    message-dispatch Edge Function, which records 'Sent' only after the provider accepts the message.

CREATE TABLE public.app_settings(key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.app_settings TO service_role;
INSERT INTO public.app_settings(key, value) VALUES ('whatsapp_automation_enabled','false'), ('email_automation_enabled','false');

CREATE FUNCTION public.app_setting_enabled(k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT coalesce((SELECT s.value = 'true'::jsonb FROM public.app_settings s WHERE s.key = k), false) $$;
REVOKE ALL ON FUNCTION public.app_setting_enabled(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_setting_enabled(text) TO service_role;

ALTER TABLE public.message_logs ALTER COLUMN status SET DEFAULT 'In-app';
UPDATE public.message_logs SET status = 'In-app' WHERE status = 'Simulated';
UPDATE public.message_logs SET status = 'Not sent: provider not configured' WHERE status = 'Failed: provider not connected';
UPDATE public.automation_jobs SET status = 'Delivered in-app' WHERE status = 'Simulated';
UPDATE public.automation_jobs SET status = 'Not sent' WHERE status = 'Failed';

CREATE OR REPLACE FUNCTION public.process_loyalty_jobs(target_rid uuid DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE j public.automation_jobs;n integer:=0;local_day date;BEGIN IF target_rid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.restaurants WHERE id=target_rid AND owner_id=auth.uid()) THEN RAISE EXCEPTION 'Not allowed';END IF;IF target_rid IS NULL AND auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Not allowed';END IF;
INSERT INTO public.rewards(restaurant_id,user_id,title,kind,expires_at) SELECT r.id,c.user_id,r.birthday_title,'birthday:'||extract(year from (now() AT TIME ZONE r.timezone))::text,now()+make_interval(days=>r.reward_days) FROM public.restaurants r JOIN public.customers c ON c.restaurant_id=r.id WHERE r.birthday_enabled AND c.marketing_consent AND c.birthday IS NOT NULL AND to_char(c.birthday,'MM-DD')=to_char(now() AT TIME ZONE r.timezone,'MM-DD') AND (target_rid IS NULL OR r.id=target_rid) ON CONFLICT DO NOTHING;
INSERT INTO public.automation_jobs(restaurant_id,user_id,workflow_id,message,channel,due_at,dedupe_key) SELECT r.id,c.user_id,w.id,w.message,w.channel,now(),w.trigger_name||':'||w.id||':'||c.id||':'||to_char(now() AT TIME ZONE r.timezone,'YYYY-MM-DD') FROM public.workflows w JOIN public.restaurants r ON r.id=w.restaurant_id JOIN public.customers c ON c.restaurant_id=r.id WHERE w.active AND c.marketing_consent AND (target_rid IS NULL OR r.id=target_rid) AND ((w.trigger_name='Birthday' AND to_char(c.birthday,'MM-DD')=to_char(now() AT TIME ZONE r.timezone,'MM-DD')) OR (w.trigger_name='Birthday reminder' AND to_char(c.birthday,'MM-DD')=to_char((now() AT TIME ZONE r.timezone)+interval '7 days','MM-DD'))) ON CONFLICT DO NOTHING;
INSERT INTO public.automation_jobs(restaurant_id,user_id,workflow_id,message,channel,due_at,dedupe_key) SELECT r.restaurant_id,r.user_id,w.id,w.message,w.channel,r.expires_at-make_interval(days=>w.delay_days),'expiry:'||w.id||':'||r.id FROM public.rewards r JOIN public.workflows w ON w.restaurant_id=r.restaurant_id JOIN public.customers c ON c.restaurant_id=r.restaurant_id AND c.user_id=r.user_id WHERE w.active AND w.trigger_name='Reward expiry' AND c.marketing_consent AND r.redeemed_at IS NULL AND r.expires_at>now() AND r.expires_at-make_interval(days=>w.delay_days)<=now() AND (target_rid IS NULL OR r.restaurant_id=target_rid) ON CONFLICT DO NOTHING; FOR j IN SELECT * FROM public.automation_jobs WHERE status='Queued' AND due_at<=now() AND (target_rid IS NULL OR restaurant_id=target_rid) AND (channel='Internal' OR NOT public.app_setting_enabled(lower(channel)||'_automation_enabled')) ORDER BY due_at FOR UPDATE SKIP LOCKED LIMIT 500 LOOP IF NOT EXISTS(SELECT 1 FROM public.customers c WHERE c.restaurant_id=j.restaurant_id AND c.user_id=j.user_id AND c.marketing_consent) OR (j.workflow_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.workflows w WHERE w.id=j.workflow_id AND w.active)) THEN UPDATE public.automation_jobs SET status='Skipped' WHERE id=j.id;CONTINUE;END IF;IF EXISTS(SELECT 1 FROM public.message_logs l WHERE l.restaurant_id=j.restaurant_id AND l.user_id=j.user_id AND l.created_at>now()-interval '24 hours' AND l.status='In-app') THEN CONTINUE;END IF;INSERT INTO public.message_logs(restaurant_id,user_id,workflow_id,message,status,dedupe_key) VALUES(j.restaurant_id,j.user_id,j.workflow_id,j.message,CASE WHEN j.channel='Internal' THEN 'In-app' ELSE 'Not sent: '||j.channel||' automation is disabled' END,j.dedupe_key) ON CONFLICT DO NOTHING;UPDATE public.automation_jobs SET status=CASE WHEN j.channel='Internal' THEN 'Delivered in-app' ELSE 'Not sent' END WHERE id=j.id;n=n+1;END LOOP;RETURN n;END $$;
REVOKE ALL ON FUNCTION public.process_loyalty_jobs(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_loyalty_jobs(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.retry_loyalty_job(jid uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN UPDATE public.automation_jobs SET status='Queued',due_at=now(),dedupe_key=dedupe_key||':retry:'||gen_random_uuid() WHERE id=jid AND status IN ('Failed','Not sent') AND EXISTS(SELECT 1 FROM public.restaurants WHERE id=restaurant_id AND owner_id=auth.uid());RETURN FOUND;END $$;
REVOKE ALL ON FUNCTION public.retry_loyalty_job(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_loyalty_job(uuid) TO authenticated, service_role;
