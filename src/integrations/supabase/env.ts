// Vercel env values were pasted as whole .env lines, e.g.
// VITE_SUPABASE_URL="VITE_SUPABASE_URL=https://…supabase.co", which makes
// createClient throw "Invalid supabaseUrl". Strip a leading NAME= prefix,
// surrounding quotes and whitespace so a pasted .env line still works.
export function cleanEnvValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .trim()
    .replace(/^[A-Za-z_][A-Za-z0-9_]*=/, '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
  return cleaned || undefined;
}
