// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GeminiProvider } from '../../supabase/functions/_shared/ai/gemini.ts';
import { AiProviderError } from '../../supabase/functions/_shared/ai/provider.ts';
import { createProvider } from '../../supabase/functions/_shared/ai/registry.ts';

const req = { system: 'sys', messages: [{ role: 'user' as const, text: 'hi' }], jsonSchema: { type: 'object' }, maxOutputTokens: 100 };
const ok = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
const fail = (status: number, message = 'x') => new Response(JSON.stringify({ error: { message } }), { status });

function fake(responses: Response[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => { calls.push({ url, init }); const r = responses.shift(); if (!r) throw new Error('no response'); return r; }) as unknown as typeof fetch;
  return { calls, impl };
}

describe('Gemini provider', () => {
  it('sends the key only in a header and parses text', async () => {
    const f = fake([ok('hello')]);
    const out = await new GeminiProvider({ apiKey: 'SECRET-KEY', models: ['m1'], fetchImpl: f.impl }).generate(req);
    expect(out).toEqual({ text: 'hello', model: 'm1' });
    expect(f.calls[0]!.url.includes('SECRET-KEY')).toBe(false);
    expect(String(f.calls[0]!.init.body).includes('SECRET-KEY')).toBe(false);
    expect((f.calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('SECRET-KEY');
  });
  it('falls back to the next model on 429 and 404', async () => {
    const f = fake([fail(429), fail(404), ok('third')]);
    const out = await new GeminiProvider({ apiKey: 'k', models: ['a', 'b', 'c'], fetchImpl: f.impl }).generate(req);
    expect(out.model).toBe('c');
  });
  it('does not fall back on auth errors', async () => {
    const f = fake([fail(403, 'bad key'), ok('never')]);
    await expect(new GeminiProvider({ apiKey: 'k', models: ['a', 'b'], fetchImpl: f.impl }).generate(req)).rejects.toThrow();
    expect(f.calls).toHaveLength(1);
  });
  it('retries once without schema when the schema is rejected', async () => {
    const f = fake([fail(400, 'Invalid schema'), ok('plain')]);
    const out = await new GeminiProvider({ apiKey: 'k', models: ['a'], fetchImpl: f.impl }).generate(req);
    expect(out.text).toBe('plain');
    expect(String(f.calls[1]!.init.body).includes('responseJsonSchema')).toBe(false);
  });
  it('maps blocked and empty answers', async () => {
    const blocked = new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 });
    await expect(new GeminiProvider({ apiKey: 'k', models: ['a'], fetchImpl: fake([blocked]).impl }).generate(req)).rejects.toMatchObject({ code: 'blocked' });
    await expect(new GeminiProvider({ apiKey: 'k', models: ['a'], fetchImpl: fake([ok('')]).impl }).generate(req)).rejects.toMatchObject({ code: 'empty_response' });
  });
  it('registry requires a key and rejects unknown providers; defaults to a free-tier model', () => {
    expect(() => createProvider(() => undefined)).toThrow(AiProviderError);
    expect(() => createProvider((k) => (k === 'AI_PROVIDER' ? 'other' : undefined))).toThrow(/Unsupported/);
    const calls: string[] = [];
    const f = fake([ok('x')]);
    const p = createProvider((k) => (k === 'GEMINI_API_KEY' ? 'k' : undefined), ((u: string, i: RequestInit) => { calls.push(u); return f.impl(u, i); }) as unknown as typeof fetch);
    return p.generate(req).then(() => expect(calls[0]).toContain('gemini-3.5-flash-lite'));
  });
});
