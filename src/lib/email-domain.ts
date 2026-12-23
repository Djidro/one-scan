// Pure email-domain checks (unit-testable). The server wrapper in
// signup.functions.ts supplies the real DNS MX resolver; this module
// itself never touches the network, so it is safe anywhere.
export type MxRecord = { exchange: string; priority: number };
export type MxResolver = (domain: string) => Promise<MxRecord[]>;
export type EmailDomainCheck =
  | { ok: true; domain: string; temporaryDnsFailure?: boolean }
  | { ok: false; domain: string; message: string };

export const FAKE_EMAIL_MESSAGE =
  "This email domain cannot receive mail. Please use a real email address.";

const RESERVED_SUFFIXES = [".example", ".test", ".invalid", ".localhost", ".local", ".internal"];
const RESERVED_DOMAINS = new Set([
  "example.com", "example.net", "example.org", "localhost", "test.com",
]);

export function emailDomain(email: string): string | null {
  const at = email.trim().toLowerCase().lastIndexOf("@");
  if (at < 1) return null;
  const domain = email.trim().toLowerCase().slice(at + 1).replace(/\.$/, "");
  if (!domain || domain.length > 253 || !domain.includes(".")) return null;
  const labels = domain.split(".");
  if (labels.some((l) => !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l) || l.length > 63)) return null;
  if (!/^[a-z]{2,}$/.test(labels[labels.length - 1])) return null;
  return domain;
}

export async function checkEmailDomain(
  email: string,
  resolveMx: MxResolver,
): Promise<EmailDomainCheck> {
  const domain = emailDomain(email);
  if (!domain) return { ok: false, domain: "", message: "Enter a valid email address." };
  if (RESERVED_DOMAINS.has(domain) || RESERVED_SUFFIXES.some((s) => domain.endsWith(s)))
    return { ok: false, domain, message: FAKE_EMAIL_MESSAGE };
  try {
    const records = await resolveMx(domain);
    // No MX, or a "null MX" (exchange "."), means the domain accepts no mail.
    const usable = (records ?? []).filter(
      (r) => r.exchange && r.exchange !== "." && r.exchange.trim() !== "",
    );
    if (usable.length === 0) return { ok: false, domain, message: FAKE_EMAIL_MESSAGE };
    return { ok: true, domain };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? "";
    // Definitive: domain does not exist / has no MX records -> reject.
    if (code === "ENOTFOUND" || code === "ENODATA" || code === "NXDOMAIN")
      return { ok: false, domain, message: FAKE_EMAIL_MESSAGE };
    // Temporary DNS trouble (timeout/SERVFAIL): do not block every real
    // signup because DNS hiccuped. Caller logs this; format/reserved
    // checks above still applied.
    return { ok: true, domain, temporaryDnsFailure: true };
  }
}
