import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

// Uploads a menu photo to the `menu-images` bucket under <restaurant_id>/ and writes the public URL
// into the sibling <input name="image_url"> so the existing form submit saves it unchanged.
export function ImageUpload({ restaurantId }: { restaurantId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <label>
      Upload photo (JPG, PNG or WebP, max 5 MB)
      <input
        type="file"
        accept={ALLOWED.join(',')}
        disabled={busy || !restaurantId}
        onChange={async (e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          if (!ALLOWED.includes(file.type)) return void toast.error('Use a JPG, PNG or WebP image.');
          if (file.size > MAX_BYTES) return void toast.error('The image must be 5 MB or smaller.');
          setBusy(true);
          const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
          const path = `${restaurantId}/${crypto.randomUUID()}.${ext}`;
          const { error } = await supabase.storage.from('menu-images').upload(path, file, { contentType: file.type, upsert: false });
          setBusy(false);
          if (error) return void toast.error(`Upload failed: ${error.message}`);
          const url = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl;
          const target = input.form?.elements.namedItem('image_url');
          if (target instanceof HTMLInputElement) target.value = url;
          toast.success('Photo uploaded. Save the product to keep it.');
        }}
      />
    </label>
  );
}
