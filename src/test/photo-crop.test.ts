import { describe, expect, it } from 'vitest';
import { cropRect, type CropFocus } from '@/lib/photo-crop';

describe('cropRect', () => {
  it.each([
    ['portrait', 3000, 4000, { sx: 0, sy: 875, sw: 3000, sh: 2250 }],
    ['landscape', 4000, 2000, { sx: 668, sy: 1, sw: 2664, sh: 1998 }],
    ['square', 2000, 2000, { sx: 0, sy: 250, sw: 2000, sh: 1500 }],
    ['4:3', 4000, 3000, { sx: 0, sy: 0, sw: 4000, sh: 3000 }],
  ])('center-crops %s to 4:3 at 1200x900', (_name, w, h, source) => {
    expect(cropRect(w, h)).toEqual({ ...source, dw: 1200, dh: 900 });
  });

  it('never upscales', () => {
    expect(cropRect(400, 600)).toMatchObject({ sw: 400, sh: 300, dw: 400, dh: 300 });
  });

  it.each([0, 0.5, 1] as CropFocus[])('keeps focal position %s inside the image', (focus) => {
    for (const [w, h] of [[3001, 4003], [4003, 2001], [999, 999]] as const) {
      const r = cropRect(w, h, focus);
      expect(r.sx).toBeGreaterThanOrEqual(0);
      expect(r.sy).toBeGreaterThanOrEqual(0);
      expect(r.sx + r.sw).toBeLessThanOrEqual(w);
      expect(r.sy + r.sh).toBeLessThanOrEqual(h);
      expect(r.sw * 3).toBe(r.sh * 4);
    }
  });

  it('puts Top at the top and Bottom at the bottom', () => {
    expect(cropRect(3000, 4000, 0).sy).toBe(0);
    expect(cropRect(3000, 4000, 1).sy).toBe(1750);
  });

  it('rejects images it cannot crop', () => {
    expect(() => cropRect(2, 2)).toThrow();
    expect(() => cropRect(NaN, 100)).toThrow();
  });
});
