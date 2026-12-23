import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export type AssistantRecommendation = { product_id: string; quantity: number };
export type AssistantReply = { text: string; recommendations: AssistantRecommendation[] };

const FRIENDLY: Record<string, string> = {
  rate_limited: 'You have reached the hourly assistant limit. Please try again later.',
  busy: 'The assistant is very busy right now. Please try again later.',
  assistant_disabled: 'The restaurant assistant is currently offline.',
  not_configured: 'The assistant is not set up yet.',
  bad_request: 'That message could not be sent. Please shorten it and try again.',
  unauthorized: 'Please sign in again to use the assistant.',
  assistant_unavailable: 'The assistant is temporarily unavailable.',
  internal: 'The assistant is temporarily unavailable.',
};

// Calls the menu-assistant Edge Function (Gemini runs server-side; no AI key in the browser).
export async function askAssistant(input: { restaurant_id: string; message: string }): Promise<AssistantReply> {
  const { data, error } = await supabase.functions.invoke('menu-assistant', { body: input });
  if (error) {
    let message = 'The assistant is temporarily unavailable.';
    if (error instanceof FunctionsHttpError) {
      const body = (await error.context.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      message = FRIENDLY[body?.error?.code ?? ''] ?? body?.error?.message ?? message;
    }
    throw new Error(message);
  }
  const reply = data as { text?: unknown; recommendations?: unknown } | null;
  if (!reply || typeof reply.text !== 'string') throw new Error('The assistant returned an unexpected answer.');
  const recs = Array.isArray(reply.recommendations) ? (reply.recommendations as AssistantRecommendation[]) : [];
  return { text: reply.text, recommendations: recs };
}
