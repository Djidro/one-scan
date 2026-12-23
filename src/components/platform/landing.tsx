import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Bot,
  CircleHelp,
  Mail,
  MessageCircle,
  MonitorSmartphone,
  QrCode,
  ScanLine,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { sendSupportEmail } from "@/lib/support.functions";
import { WHATSAPP_SUPPORT_URL } from "@/lib/support";

const features = [
  { icon: QrCode, title: "QR Ordering", text: "Digital menus and orders" },
  { icon: MonitorSmartphone, title: "Smart POS", text: "Manage sales and payments" },
  { icon: UsersRound, title: "Waiter Management", text: "Accept and manage orders" },
  { icon: Bot, title: "AI Talk to Menu", text: "Help customers discover food" },
];

const faqs = [
  ["How do customers order?", "They scan the table QR code, choose from the menu, write their name and table number, and send the order. No app or sign-in needed."],
  ["How does my waiter join?", "You create the waiter name and PIN in Staff, then send the 20-minute link. The waiter enters the PIN only — no email or account."],
  ["What if an item is unavailable?", "The waiter can cancel the order and write the reason. The customer sees the cancellation and the reason on their screen."],
  ["Can I see my sales live?", "Yes. Orders, receipts, shifts and sales reports update live in your owner workspace."],
];

function EmailSupportForm() {
  const send = useServerFn(sendSupportEmail);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await send({
        data: {
          name: String(f.get("name") ?? ""),
          email: String(f.get("email") ?? ""),
          cafe: String(f.get("cafe") ?? ""),
          message: String(f.get("message") ?? ""),
          website: String(f.get("website") ?? ""),
        },
      });
      setDone(true);
      toast.success("Message sent. We will reply to your email.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Message could not be sent");
    } finally {
      setBusy(false);
    }
  }
  if (done) return <p className="help-done">Thank you! Your message was sent. We will reply to your email.</p>;
  return (
    <form className="help-form" onSubmit={submit}>
      <input name="name" required minLength={2} maxLength={100} placeholder="Your name" aria-label="Your name" />
      <input name="email" type="email" required maxLength={255} placeholder="Your email (for our reply)" aria-label="Your email" />
      <input name="cafe" maxLength={100} placeholder="Cafe name (optional)" aria-label="Cafe name" />
      <textarea name="message" required minLength={10} maxLength={3000} rows={4} placeholder="How can we help?" aria-label="Your message" />
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="help-honeypot" />
      <button type="submit" disabled={busy} className="landing-cta">
        {busy ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}

export function Landing({ onDemo }: { onDemo: () => void }) {
  const [showEmail, setShowEmail] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  return (
    <div className="landing">
      <header className="landing-top">
        <span className="landing-logo"><ScanLine /> StampFlow</span>
      </header>
      <main className="landing-main">
        <p className="landing-pill">SMART RESTAURANT PLATFORM</p>
        <h1>Your café. Your orders. All in one place.</h1>
        <p className="landing-accent">Smarter dining starts here.</p>
        <p className="landing-sub">
          Manage QR menus, customer orders, waiters and sales from one simple platform.
        </p>
        <Link to="/auth" search={{ mode: "signup", next: "/manage/settings" }} className="landing-cta">
          Create your café <ArrowRight size={18} />
        </Link>
        <Link to="/auth" search={{ next: "/" }} className="landing-signin">Sign in</Link>
        <p className="landing-demo">
          New to StampFlow?{" "}
          <button type="button" onClick={onDemo}>Explore the live demo ↗</button>
        </p>

        <h2 className="landing-h2">Everything your café needs</h2>
        <div className="landing-features">
          {features.map(({ icon: Icon, title, text }) => (
            <article key={title} className="landing-feature">
              <Icon />
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>

        <section className="help-section" aria-label="Support" id="help">
          <h2>Need help?</h2>
          <p>We're here to help you get started with StampFlow.</p>
          <div className="help-actions">
            <a href={WHATSAPP_SUPPORT_URL} target="_blank" rel="noreferrer" className="help-btn">
              <MessageCircle /> WhatsApp Support
            </a>
            <button type="button" className="help-btn" onClick={() => setShowEmail(!showEmail)}>
              <Mail /> Email Support
            </button>
            <button type="button" className="help-btn" onClick={() => setShowHelp(!showHelp)}>
              <CircleHelp /> Help Center
            </button>
          </div>
          {showEmail && <EmailSupportForm />}
          {showHelp && (
            <div className="help-faqs">
              {faqs.map(([q, a]) => (
                <article key={q}>
                  <h3>{q}</h3>
                  <p>{a}</p>
                </article>
              ))}
            </div>
          )}
        </section>
        <p className="landing-footer">© 2026 StampFlow · stampflow.net</p>
      </main>
    </div>
  );
}
