// Provider-neutral AI interface. To add Claude (or any provider): implement AIProvider
// in a new file and register it in registry.ts.
export type AiErrorCode = 'rate_limited' | 'unavailable' | 'bad_request' | 'blocked' | 'empty_response' | 'not_configured';
export class AiProviderError extends Error {
  constructor(public code: AiErrorCode, message: string, public status?: number) {
    super(message);
    this.name = 'AiProviderError';
  }
}
export type ChatTurn = { role: 'user' | 'assistant'; text: string };
export type GenerateRequest = { system: string; messages: ChatTurn[]; jsonSchema?: Record<string, unknown>; maxOutputTokens: number };
export type GenerateResult = { text: string; model: string };
export interface AIProvider {
  readonly name: string;
  generate(req: GenerateRequest): Promise<GenerateResult>;
}
