import { z } from "zod";
export const supportSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  cafe: z.string().trim().max(100).optional().default(""),
  message: z.string().trim().min(10).max(3000),
  website: z.string().max(0).optional().default(""), // honeypot
});
export type SupportInput = z.infer<typeof supportSchema>;
export const WHATSAPP_SUPPORT_URL =
  "https://wa.me/96878440900?text=" +
  encodeURIComponent("Hello StampFlow, I need help getting started.");

/** Verified sending domain in Resend; the from address must stay on it. */
export const SUPPORT_FROM_DOMAIN = "stampflow.net";
export const SUPPORT_FROM = `StampFlow Support <noreply@${SUPPORT_FROM_DOMAIN}>`;

/**
 * Extra cleaning for env values pasted into Vercel: a leading "Bearer "
 * (copied from an Authorization header) or surrounding whitespace/quotes
 * would make Resend reject the key. Never log the value itself.
 */
export function cleanResendKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = value.trim().replace(/^Bearer\s+/i, "").trim();
  return cleaned || undefined;
}

/** Strip anything that could be an email address or API key from a log line. */
export function sanitizeForLog(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\bre_[A-Za-z0-9_-]+/g, "[key]")
    .slice(0, 200);
}

export type ResendFailureLog = {
  status: number;
  errorName: string;
  message: string;
  fromDomain: string;
  keyConfigured: boolean;
  keyFormatOk: boolean;
  inboxConfigured: boolean;
  inboxValid: boolean;
  envWasCleaned: boolean;
};

/**
 * Safe diagnostics for a failed Resend send: HTTP status + Resend's error
 * name/message (sanitized), plus boolean env checks. Contains no API key
 * and no email address, so it is safe for server logs.
 */
export function resendFailureLog(args: {
  status: number;
  body: unknown;
  apiKey: string | undefined;
  inbox: string | undefined;
  envWasCleaned: boolean;
}): ResendFailureLog {
  const b = (args.body ?? {}) as { name?: unknown; message?: unknown };
  const rawName = typeof b.name === "string" ? b.name : "";
  return {
    status: args.status,
    errorName: /^[a-z][a-z0-9_]*$/.test(rawName) ? rawName : "unknown",
    message: sanitizeForLog(typeof b.message === "string" ? b.message : ""),
    fromDomain: SUPPORT_FROM_DOMAIN,
    keyConfigured: !!args.apiKey,
    keyFormatOk: !!args.apiKey && args.apiKey.startsWith("re_"),
    inboxConfigured: !!args.inbox,
    inboxValid: !!args.inbox && z.string().email().safeParse(args.inbox).success,
    envWasCleaned: args.envWasCleaned,
  };
}
