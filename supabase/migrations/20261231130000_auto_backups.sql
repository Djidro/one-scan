-- Weekly café backups: private bucket + run log. Safe to run more than once.
-- Only the server (service role) writes; a café owner can only read their own.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cafe-backups', 'cafe-backups', false, 10485760, ARRAY['application/gzip','application/x-gzip'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS cafe_backups_owner_select ON storage.objects;
CREATE POLICY cafe_backups_owner_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'cafe-backups' AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id::text = (storage.foldername(name))[1] AND r.owner_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.backup_runs (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  week text NOT NULL,
  status text NOT NULL CHECK (status IN ('ok','failed')),
  size_bytes bigint,
  order_count integer,
  error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_id, week)
);
ALTER TABLE public.backup_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.backup_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.backup_runs TO authenticated;
GRANT ALL ON public.backup_runs TO service_role;

DROP POLICY IF EXISTS backup_runs_owner_select ON public.backup_runs;
CREATE POLICY backup_runs_owner_select ON public.backup_runs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id = restaurant_id AND r.owner_id = auth.uid()));
