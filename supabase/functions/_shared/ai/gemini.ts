import { AiProviderError, type AIProvider, type GenerateRequest, type GenerateResult } from './provider.ts';

export type GeminiOptions = {
  apiKey: string;
  models: string[]; // tried in order; later ones are fallbacks
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};
type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
};

export class GeminiProvider implements AIProvider {
  readonly name = 'gemini';
  constructor(private opts: GeminiOptions) {
    if (!opts.apiKey) throw new AiProviderError('not_configured', 'GEMINI_API_KEY is not set');
    if (opts.models.length === 0) throw new AiProviderError('not_configured', 'No Gemini model configured');
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    let last: AiProviderError = new AiProviderError('unavailable', 'No Gemini model could be reached');
    for (const model of this.opts.models) {
      try {
        return await this.callModel(model, req, true);
      } catch (e) {
        if (!(e instanceof AiProviderError)) throw e;
        last = e;
        // Only transient/model-availability problems justify trying the fallback model.
        if (e.code !== 'rate_limited' && e.code !== 'unavailable') throw e;
      }
    }
    throw last;
  }

  private async callModel(model: string, req: GenerateRequest, withSchema: boolean): Promise<GenerateResult> {
    const doFetch = this.opts.fetchImpl ?? fetch;
    const generationConfig: Record<string, unknown> = { maxOutputTokens: req.maxOutputTokens };
    if (withSchema && req.jsonSchema) {
      generationConfig['responseMimeType'] = 'application/json';
      generationConfig['responseJsonSchema'] = req.jsonSchema;
    }
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
      generationConfig,
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 25000);
    let res: Response;
    try {
      res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.opts.apiKey },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch {
      throw new AiProviderError('unavailable', `Gemini request to ${model} failed or timed out`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const detail = ((await res.json().catch(() => ({}))) as GeminiResponse).error?.message ?? '';
      if (res.status === 400 && withSchema && req.jsonSchema && /schema/i.test(detail)) return this.callModel(model, req, false);
      if (res.status === 429) throw new AiProviderError('rate_limited', `Gemini quota reached for ${model}`, 429);
      if (res.status === 404 || res.status >= 500) throw new AiProviderError('unavailable', `Gemini ${model} unavailable (${res.status})`, res.status);
      throw new AiProviderError('bad_request', `Gemini rejected the request (${res.status}): ${detail.slice(0, 200)}`, res.status);
    }
    const data = (await res.json()) as GeminiResponse;
    if (data.promptFeedback?.blockReason) throw new AiProviderError('blocked', 'The request was blocked by the model safety filter');
    const cand = data.candidates?.[0];
    if (cand?.finishReason === 'SAFETY') throw new AiProviderError('blocked', 'The answer was blocked by the model safety filter');
    const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
    if (!text) throw new AiProviderError('empty_response', 'Gemini returned an empty answer');
    return { text, model };
  }
}
