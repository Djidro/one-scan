/** Where to keep the photo along the axis that gets cut off: start (top/left), middle, end. */
export type CropFocus = 0 | 0.5 | 1;

/** Largest exact 4:3 crop of a w×h image, output capped at 1200×900 (never upscaled). */
export function cropRect(width: number, height: number, focus: CropFocus = 0.5) {
  const unit = Math.floor(Math.min(width / 4, height / 3));
  if (!Number.isFinite(unit) || unit < 1) throw new Error('Image is too small to crop');
  const sw = unit * 4;
  const sh = unit * 3;
  const out = Math.min(unit, 300);
  return {
    sx: Math.round((width - sw) * focus),
    sy: Math.round((height - sh) * focus),
    sw,
    sh,
    dw: out * 4,
    dh: out * 3,
  };
}
