import { z } from "zod";
export const supportSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  cafe: z.string().trim().max(100).optional().default(""),
  message: z.string().trim().min(10).max(3000),
  website: z.string().max(0).optional().default(""), // honeypot
});
export type SupportInput = z.infer<typeof supportSchema>;
/** WhatsApp Support link (number only inside the link, never shown as text). */
export const WHATSAPP_SUPPORT_URL =
  "https://wa.me/96878440900?text=" +
  encodeURIComponent("Hello StampFlow, I need help getting started.");
export const SUPPORT_SUCCESS_MESSAGE =
  "Message received. Thank you! We will reply to your email.";
