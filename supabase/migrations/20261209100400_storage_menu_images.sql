-- Public bucket for menu photos. Objects live at <restaurant_id>/<file>; only that restaurant's owner may write.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('menu-images', 'menu-images', true, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY menu_images_owner_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'menu-images' AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id::text = (storage.foldername(name))[1] AND r.owner_id = auth.uid()));
CREATE POLICY menu_images_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'menu-images' AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id::text = (storage.foldername(name))[1] AND r.owner_id = auth.uid()));
CREATE POLICY menu_images_owner_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'menu-images' AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id::text = (storage.foldername(name))[1] AND r.owner_id = auth.uid()))
  WITH CHECK (bucket_id = 'menu-images' AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id::text = (storage.foldername(name))[1] AND r.owner_id = auth.uid()));
CREATE POLICY menu_images_owner_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'menu-images' AND EXISTS (SELECT 1 FROM public.restaurants r WHERE r.id::text = (storage.foldername(name))[1] AND r.owner_id = auth.uid()));
