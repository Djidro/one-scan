import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { CropFocus } from '@/lib/photo-crop';
import { processPhoto } from '@/lib/photo-process';
import { PhotoFrame } from './photo-frame';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

// Uploads a menu photo to the `menu-images` bucket under <restaurant_id>/ and writes the public URL
// into the sibling <input name="image_url"> so the existing form submit saves it unchanged.
export function ImageUpload({ restaurantId, currentUrl }: { restaurantId: string; currentUrl?: string | null | undefined }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(currentUrl ?? '');
  const [chosen, setChosen] = useState<{ file: File; url: string } | null>(null);
  const [focus, setFocus] = useState<CropFocus>(0.5);
  const [shape, setShape] = useState(4 / 3);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (chosen) URL.revokeObjectURL(chosen.url); }, [chosen]);
  // Native form validation stops "Save" from silently dropping a photo that is not uploaded yet.
  useEffect(() => {
    inputRef.current?.setCustomValidity(chosen ? 'Tap "Use this photo" or "Cancel photo" before saving.' : '');
  }, [chosen]);

  function discard() {
    setChosen(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  async function upload() {
    const input = inputRef.current;
    if (!chosen || !input) return;
    setBusy(true);
    try {
      const photo = await processPhoto(chosen.file, focus);
      const ext = photo.type === 'image/png' ? 'png' : photo.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${restaurantId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from('menu-images').upload(path, photo, { contentType: photo.type, upsert: false });
      if (error) return void toast.error(`Upload failed: ${error.message}`);
      const url = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl;
      const target = input.form?.elements.namedItem('image_url');
      if (target instanceof HTMLInputElement) target.value = url;
      setSaved(url);
      discard();
      toast.success('Photo uploaded. Save the product to keep it.');
    } catch (e) {
      toast.error(`Upload failed: ${e instanceof Error ? e.message : 'try again'}`);
    } finally {
      setBusy(false);
    }
  }

  // The preview uses the same fraction as cropRect, so it matches the uploaded crop.
  const position = `${focus * 100}% ${focus * 100}%`;
  const wide = shape > 4 / 3 + 0.01;
  const tall = shape < 4 / 3 - 0.01;
  const choices: [CropFocus, string][] = [[0, wide ? 'Left' : 'Top'], [0.5, 'Center'], [1, wide ? 'Right' : 'Bottom']];

  return (
    <div className="photo-upload">
      <label>
        Upload photo (JPG, PNG or WebP, max 5 MB)
        <input
          ref={inputRef}
          type="file"
          accept={ALLOWED.join(',')}
          disabled={!restaurantId}
          onClick={(e) => { if (busy) e.preventDefault(); }}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (!file || busy) return;
            const error = !ALLOWED.includes(file.type) ? 'Use a JPG, PNG or WebP image.' : file.size > MAX_BYTES ? 'The image must be 5 MB or smaller.' : '';
            if (error) {
              discard();
              return void toast.error(error);
            }
            setFocus(0.5);
            setShape(4 / 3);
            setChosen({ file, url: URL.createObjectURL(file) });
          }}
        />
      </label>
      {chosen ? (
        <>
          <img
            className="photo-preview"
            src={chosen.url}
            alt="Preview of the new photo"
            style={{ objectPosition: position }}
            onLoad={(e) => setShape(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          />
          {(wide || tall) && (
            <div className="photo-actions" role="group" aria-label="Photo position">
              {choices.map(([value, label]) => (
                <button type="button" key={value} aria-pressed={focus === value} disabled={busy} onClick={() => setFocus(value)}>{label}</button>
              ))}
            </div>
          )}
          <div className="photo-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void upload()}>{busy ? 'Uploading…' : 'Use this photo'}</button>
            <button type="button" disabled={busy} onClick={discard}>Cancel photo</button>
          </div>
        </>
      ) : saved ? (
        <PhotoFrame src={saved} alt="Current photo" />
      ) : null}
    </div>
  );
}
