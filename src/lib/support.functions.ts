import { createServerFn } from "@tanstack/react-start";
import { supportSchema } from "./support";
import { cleanEnvValue } from "@/integrations/supabase/env";

/**
 * Email Support: the form posts here; the server sends via Resend to the
 * support inbox from env (SUPPORT_INBOX_EMAIL). The address never appears
 * in client code or a mailto link. Sender gets replies via reply_to.
 */
export const sendSupportEmail = createServerFn({ method: "POST" })
  .validator((v: unknown) => supportSchema.parse(v))
  .handler(async ({ data }) => {
    const apiKey = cleanEnvValue(process.env["RESEND_API_KEY"]);
    const inbox = cleanEnvValue(process.env["SUPPORT_INBOX_EMAIL"]);
    if (!apiKey || !inbox)
      throw new Error("Email support is not set up yet. Please use WhatsApp Support.");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "StampFlow Support <noreply@stampflow.net>",
        to: [inbox],
        reply_to: data.email,
        subject: `StampFlow help: ${data.name}${data.cafe ? ` (${data.cafe})` : ""}`,
        text: `Name: ${data.name}\nEmail: ${data.email}\nCafe: ${data.cafe || "-"}\n\n${data.message}`,
      }),
    });
    if (!res.ok) throw new Error("Message could not be sent. Please use WhatsApp Support.");
    return true;
  });
