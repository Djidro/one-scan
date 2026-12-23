// Vercel env values were pasted as whole .env lines, e.g.
// VITE_SUPABASE_URL="VITE_SUPABASE_URL=https://example.supabase.co", which makes
// createClient throw "Invalid supabaseUrl". Strip a leading NAME= prefix,
// surrounding quotes and whitespace so a pasted .env line still works.
export function cleanEnvValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const unquote = (v: string) =>
    v
      .trim()
      .replace(/^(['"])(.*)\1$/, "$2")
      .trim();
  // Unquote first so '"NAME=value"' is handled as well as 'NAME="value"'.
  // Only an upper-case env-style name is stripped, so a value that merely
  // contains '=' is left alone.
  const cleaned = unquote(unquote(value).replace(/^[A-Z][A-Z0-9_]*=/, ""));
  return cleaned || undefined;
}

/**
 * True for a Supabase secret/service-role key (new `sb_secret_...` keys and
 * legacy service-role JWTs). Such a key bypasses RLS and must never be used
 * as the publishable/browser key: if it is pasted into a VITE_* variable it
 * would be compiled into the client bundle for anyone to extract.
 */
export function isSupabaseSecretKey(value: string | undefined): boolean {
  if (!value) return false;
  if (value.startsWith("sb_secret_")) return true;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = parts[1]!.replaceAll("-", "+").replaceAll("_", "/");
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded)) as { role?: unknown };
    return claims.role === "service_role";
  } catch {
    return false;
  }
}
