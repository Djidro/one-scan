// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps, ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  search: { next: "/", mode: "signup" },
  auth: { signUp: vi.fn(), resetPasswordForEmail: vi.fn() },
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ ...options, useSearch: () => h.search }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: h.auth } }));
vi.mock("@/components/platform/session", () => ({ useSession: () => ({ user: null }) }));
vi.mock("@/components/platform/brand", () => ({ Brand: () => null }));
vi.mock("@/components/ui/button", () => ({ Button: (p: ComponentProps<"button">) => <button {...p} /> }));
vi.mock("@/lib/loyalty", () => ({ pageHead: () => ({}) }));
vi.mock("@/lib/telegram.functions", () => ({ notifyNewSignup: vi.fn() }));

import { Route } from "@/routes/auth";
import { RESET_SENT_MESSAGE, SIGNUP_SENT_MESSAGE } from "@/lib/auth-security";

const Auth = (Route as unknown as { component: ComponentType }).component;
const field = (label: string) => screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;
const open = (mode: string) => { h.search.mode = mode; render(<Auth />); };
function send(button: string, email: string) {
  fireEvent.change(field("Email address"), { target: { value: email } });
  fireEvent.submit(screen.getByRole("button", { name: button }).closest("form")!);
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("auth page behaviour", () => {
  it("suggests a password only on tap, and toggles visibility", () => {
    open("signup");
    const password = field("Password");
    expect(password.value).toBe("");
    expect(password.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Suggest a strong password" }));
    expect(password.value).toHaveLength(20);
    expect(password.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password.type).toBe("password");
  });
  it.each([
    ["new address", { data: { user: { identities: [{}] }, session: null }, error: null }],
    ["registered address", { data: { user: { identities: [] }, session: null }, error: null }],
  ])("signup shows the same message for a %s", async (_, result) => {
    h.auth.signUp.mockResolvedValue(result);
    open("signup");
    send("Create account", "a@example.com");
    expect(await screen.findByText(SIGNUP_SENT_MESSAGE)).toBeTruthy();
  });
  it("signup never calls Supabase for a disposable address", async () => {
    open("signup");
    send("Create account", "a@mailinator.com");
    expect(await screen.findByText(/Temporary inboxes/)).toBeTruthy();
    expect(h.auth.signUp).not.toHaveBeenCalled();
  });
  it("forgot password stays neutral on a per-address limit, then cools down", async () => {
    h.auth.resetPasswordForEmail.mockResolvedValue({ error: { status: 429, code: "over_email_send_rate_limit" } });
    open("forgot");
    send("Send reset link", "a@example.com");
    expect(await screen.findByText(RESET_SENT_MESSAGE)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Send again in/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
