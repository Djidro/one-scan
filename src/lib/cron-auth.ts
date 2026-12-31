import { createHash, timingSafeEqual } from "node:crypto";

/** Vercel Cron sends "Authorization: Bearer $CRON_SECRET". Fails closed. */
export function isCronRequest(header: string | null, secret: string | undefined) {
  if (!secret || secret.length < 16 || !header) return false;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(hash(header), hash(`Bearer ${secret}`));
}
