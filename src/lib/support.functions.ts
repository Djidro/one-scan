import { createServerFn } from "@tanstack/react-start";
import { cleanResendKey, resendFailureLog, SUPPORT_FROM, supportSchema } from "./support";
import { cleanEnvValue } from "@/integrations/supabase/env";

/**
 * Email Support: the form posts here; the server sends via Resend to the
 * support inbox from env (SUPPORT_INBOX_EMAIL). The address never appears
 * in client code or a mailto link. Sender gets replies via reply_to.
 * Failures log safe diagnostics only (status + Resend error name/message,
 * boolean env checks) — never the API key or any email address.
 */
export const sendSupportEmail = createServerFn({ method: "POST" })
  .validator((v: unknown) => supportSchema.parse(v))
  .handler(async ({ data }) => {
    const rawKey = process.env["RESEND_API_KEY"];
    const rawInbox = process.env["SUPPORT_INBOX_EMAIL"];
    const apiKey = cleanResendKey(cleanEnvValue(rawKey));
    const inbox = cleanEnvValue(rawInbox);
    const envWasCleaned = rawKey !== apiKey || rawInbox !== inbox;
    if (!apiKey || !inbox) {
      console.error(
        "[support-email] not_configured",
        resendFailureLog({ status: 0, body: null, apiKey, inbox, envWasCleaned }),
      );
      throw new Error("Email support is not set up yet. Please use WhatsApp Support.");
    }
    let res: Response;
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: SUPPORT_FROM,
          to: [inbox],
          reply_to: data.email,
          subject: `StampFlow help: ${data.name}${data.cafe ? ` (${data.cafe})` : ""}`,
          text: `Name: ${data.name}\nEmail: ${data.email}\nCafe: ${data.cafe || "-"}\n\n${data.message}`,
        }),
      });
    } catch (err) {
      console.error("[support-email] network_error", {
        ...resendFailureLog({ status: 0, body: null, apiKey, inbox, envWasCleaned }),
        errorName: err instanceof Error ? err.name : "unknown",
      });
      throw new Error("Message could not be sent. Please use WhatsApp Support.");
    }
    if (!res.ok) {
      const body: unknown = await res.json().catch(() => null);
      console.error(
        "[support-email] resend_failed",
        resendFailureLog({ status: res.status, body, apiKey, inbox, envWasCleaned }),
      );
      throw new Error("Message could not be sent. Please use WhatsApp Support.");
    }
    console.info("[support-email] sent", { status: res.status, fromDomain: "stampflow.net" });
    return true;
  });
