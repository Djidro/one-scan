import { AiProviderError, type AIProvider } from './provider.ts';
import { GeminiProvider } from './gemini.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'; // free-tier eligible; override with GEMINI_MODEL
export const DEFAULT_GEMINI_FALLBACKS = 'gemini-3.1-flash-lite';

export function createProvider(env: (key: string) => string | undefined, fetchImpl?: typeof fetch): AIProvider {
  const name = (env('AI_PROVIDER') ?? 'gemini').toLowerCase();
  switch (name) {
    case 'gemini': {
      const models = [env('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL, ...(env('GEMINI_FALLBACK_MODELS') ?? DEFAULT_GEMINI_FALLBACKS).split(',')]
        .map((m) => m.trim()).filter((m, i, a) => m && a.indexOf(m) === i);
      return new GeminiProvider({ apiKey: env('GEMINI_API_KEY') ?? '', models, ...(fetchImpl ? { fetchImpl } : {}) });
    }
    default:
      throw new AiProviderError('not_configured', `Unsupported AI_PROVIDER "${name}". Supported: gemini.`);
  }
}
