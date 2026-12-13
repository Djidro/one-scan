// POST { restaurant_id, message }  ->  { text, recommendations, provider, model }
// Authenticated (Supabase user JWT verified in code). Gemini key stays server-side.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, errorResponse, jsonResponse, log, UUID_RE } from '../_shared/http.ts';
import { AiProviderError } from '../_shared/ai/provider.ts';
import { createProvider } from '../_shared/ai/registry.ts';
import { RESPONSE_SCHEMA, buildSystemInstruction, parseAssistantOutput, validateAssistantRequest, type MenuItem } from '../_shared/assistant.ts';

const env = (k: string) => Deno.env.get(k);
const intEnv = (k: string, d: number) => { const n = Number(env(k)); return Number.isFinite(n) && n > 0 ? n : d; };

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('origin'), env('ALLOWED_ORIGINS'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Use POST', cors);
  const reqId = crypto.randomUUID().slice(0, 8);
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) return errorResponse(401, 'unauthorized', 'Sign in to use the assistant', cors);
    const url = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY'), service = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anon || !service) return errorResponse(500, 'not_configured', 'Supabase environment is incomplete', cors);
    const opts = { auth: { persistSession: false, autoRefreshToken: false } };
    const userDb = createClient(url, anon, { ...opts, global: { headers: { Authorization: authHeader } } });
    const admin = createClient(url, service, opts);

    const { data: auth, error: authErr } = await userDb.auth.getUser(authHeader.slice(7));
    if (authErr || !auth.user) return errorResponse(401, 'unauthorized', 'Your session has expired. Sign in again.', cors);
    const userId = auth.user.id;

    const input = validateAssistantRequest(await req.json().catch(() => null), UUID_RE);
    if (!input) return errorResponse(400, 'bad_request', 'Invalid request', cors);

    const { data: allowed } = await userDb.rpc('consume_request', { action_name: 'assistant' });
    if (allowed !== true) return errorResponse(429, 'rate_limited', 'You have reached the hourly assistant limit. Try again later.', cors);

    const { data: restaurant } = await userDb.rpc('get_public_restaurant', { rid: input.restaurant_id }).single();
    if (!restaurant) return errorResponse(404, 'not_found', 'Restaurant not found', cors);
    if (!restaurant.assistant_enabled) return errorResponse(403, 'assistant_disabled', 'The assistant is offline for this restaurant', cors);

    const { data: quota } = await admin.rpc('consume_ai_quota', {
      p_restaurant: input.restaurant_id, p_restaurant_limit: intEnv('AI_RESTAURANT_DAILY_LIMIT', 300), p_global_limit: intEnv('AI_GLOBAL_DAILY_LIMIT', 800),
    });
    if (quota !== 'ok') return errorResponse(429, 'busy', 'The assistant is very busy right now. Please try again later.', cors);

    const { data: products } = await userDb.from('menu_products')
      .select('id,name,category,description,price,ingredients,available').eq('restaurant_id', input.restaurant_id).order('category').limit(400);
    const menu = (products ?? []) as MenuItem[];
    const { data: hist } = await userDb.from('assistant_messages').select('role,content')
      .eq('restaurant_id', input.restaurant_id).eq('user_id', userId).order('created_at', { ascending: false }).limit(12);
    const history = ((hist ?? []) as { role: 'user' | 'assistant'; content: string }[]).reverse();

    // Env secret wins; otherwise a key stored in Supabase Vault (server-only).
    const geminiKey = env('GEMINI_API_KEY') || ((await admin.rpc('get_server_secret', { secret_name: 'gemini_api_key' })).data as string | null) || undefined;
    const provider = createProvider((k) => (k === 'GEMINI_API_KEY' ? geminiKey : env(k)));
    const result = await provider.generate({
      system: buildSystemInstruction({ name: restaurant.name, currency: restaurant.currency, language: restaurant.language ?? 'en' }, menu),
      messages: [...history.map((h) => ({ role: h.role, text: h.content })), { role: 'user', text: input.message }],
      jsonSchema: RESPONSE_SCHEMA,
      maxOutputTokens: 1024,
    });
    const out = parseAssistantOutput(result.text, menu);
    if (!out.text) throw new AiProviderError('empty_response', 'Empty assistant reply');

    await admin.from('assistant_messages').insert([
      { restaurant_id: input.restaurant_id, user_id: userId, role: 'user', content: input.message },
      { restaurant_id: input.restaurant_id, user_id: userId, role: 'assistant', content: out.text },
    ]);
    log('menu-assistant', 'info', 'answered', { reqId, provider: provider.name, model: result.model, recs: out.recommendations.length });
    return jsonResponse(200, { text: out.text, recommendations: out.recommendations, provider: provider.name, model: result.model }, cors);
  } catch (e) {
    if (e instanceof AiProviderError) {
      log('menu-assistant', 'error', e.message, { reqId, code: e.code, status: e.status });
      if (e.code === 'not_configured') return errorResponse(503, 'not_configured', 'The assistant is not configured yet', cors);
      if (e.code === 'rate_limited') return errorResponse(429, 'busy', 'The assistant is very busy right now. Please try again later.', cors);
      if (e.code === 'blocked') return errorResponse(422, 'blocked', 'I cannot help with that request.', cors);
      return errorResponse(502, 'assistant_unavailable', 'The assistant is temporarily unavailable.', cors);
    }
    log('menu-assistant', 'error', e instanceof Error ? e.message : 'unknown error', { reqId });
    return errorResponse(500, 'internal', 'Something went wrong', cors);
  }
});
