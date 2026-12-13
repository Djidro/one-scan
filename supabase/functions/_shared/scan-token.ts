// Server-issued anonymous scan session tokens: v1.<base64url payload>.<base64url HMAC-SHA256>.
export type ScanTokenPayload = { sid: string; rid: string; iat: number; exp: number };
const enc = new TextEncoder();
const TTL_SECONDS = 30 * 24 * 3600;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
async function hmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error('SCAN_TOKEN_SECRET must be at least 32 characters');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function signScanToken(secret: string, rid: string, sid: string, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  const payload: ScanTokenPayload = { sid, rid, iat, exp: iat + TTL_SECONDS };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(`v1.${body}`));
  return `v1.${body}.${b64url(new Uint8Array(sig))}`;
}

/** Returns the payload only if signature, restaurant binding and expiry are all valid. */
export async function verifyScanToken(secret: string, token: string, rid: string, now = Date.now()): Promise<ScanTokenPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) return null;
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), fromB64url(parts[2]), enc.encode(`v1.${parts[1]}`));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64url(parts[1]))) as ScanTokenPayload;
    if (p.rid !== rid || typeof p.sid !== 'string' || p.exp * 1000 < now) return null;
    return p;
  } catch {
    return null;
  }
}

/** Keyed hash so raw IP addresses are never stored. */
export async function hashIp(secret: string, ip: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(`ip:${ip}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}
