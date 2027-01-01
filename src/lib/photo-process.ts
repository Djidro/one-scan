import { cropRect, type CropFocus } from './photo-crop';

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));

/** Crops and resizes in the browser. Returns the original file if anything fails. */
export async function processPhoto(file: File, focus: CropFocus): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const r = cropRect(bitmap.width, bitmap.height, focus);
      const canvas = document.createElement('canvas');
      canvas.width = r.dw;
      canvas.height = r.dh;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, r.sx, r.sy, r.sw, r.sh, 0, 0, r.dw, r.dh);
      // Browsers that cannot encode WebP (Safari) silently return PNG, so check the type.
      const webp = await encode(canvas, 'image/webp');
      if (webp?.type === 'image/webp') return webp;
      // JPEG has no transparency: put white behind the photo.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, r.dw, r.dh);
      const jpeg = await encode(canvas, 'image/jpeg');
      return jpeg?.type === 'image/jpeg' ? jpeg : file;
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}
