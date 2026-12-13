-- Server-only secrets via Supabase Vault. Edge Functions use these when the matching
-- environment secret is not set (env always wins). Readable only by service_role.
CREATE FUNCTION public.get_server_secret(secret_name text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, vault AS
$$ SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = secret_name LIMIT 1 $$;
REVOKE ALL ON FUNCTION public.get_server_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_server_secret(text) TO service_role;

SELECT vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'scan_token_secret', 'HMAC key for QR scan tokens (generated in-database)')
WHERE NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'scan_token_secret');
-- To store the Gemini key without dashboard secrets:
--   select vault.create_secret('<GEMINI_KEY>', 'gemini_api_key');
