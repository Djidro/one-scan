import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { checkEmailDomain } from "./email-domain";

// Server-side MX check before signup: with email confirmation OFF, a
// made-up address would otherwise create a working account. The domain
// must exist and publish MX records that accept mail.
// Note: this guards the StampFlow signup form. Someone calling the
// Supabase Auth API directly bypasses app code (Postgres cannot do DNS),
// so keep Supabase rate limits / captcha options in mind if abused.
const cache = new Map<string, { ok: boolean; expires: number }>();

export const validateSignupEmail = createServerFn({ method: "POST" })
  .validator((v: unknown) =>
    z.object({ email: z.string().trim().email().max(255) }).parse(v),
  )
  .handler(async ({ data }) => {
    const domain = data.email.trim().toLowerCase().split("@").pop() ?? "";
    const hit = cache.get(domain);
    if (hit && hit.expires > Date.now())
      return hit.ok
        ? { ok: true as const }
        : {
            ok: false as const,
            message:
              "This email domain cannot receive mail. Please use a real email address.",
          };
    const { resolveMx } = await import("node:dns/promises");
    const result = await Promise.race([
      checkEmailDomain(data.email, (d) => resolveMx(d)),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(Object.assign(new Error("dns timeout"), { code: "ETIMEOUT" })),
          3000,
        ),
      ),
    ]).catch(() => ({ ok: true as const, domain, temporaryDnsFailure: true as const }));
    if (!("temporaryDnsFailure" in result && result.temporaryDnsFailure)) {
      cache.set(domain, { ok: result.ok, expires: Date.now() + 60 * 60 * 1000 });
    } else {
      console.error("[signup-email] mx_check_temporary_failure", { domain });
    }
    return result.ok
      ? { ok: true as const }
      : { ok: false as const, message: result.message };
  });
