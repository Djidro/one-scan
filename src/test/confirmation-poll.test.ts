import { describe, expect, it } from "vitest";
import {
  CONFIRMATION_POLL_MS,
  confirmationAttemptOutcome,
  isEmailNotConfirmedError,
  isExistingAccountSignup,
} from "@/lib/confirmation-poll";

describe("signup confirmation auto-continue", () => {
  it("polls every 5 seconds", () => {
    expect(CONFIRMATION_POLL_MS).toBe(5000);
  });
  it("continues when sign-in succeeds after confirmation", () => {
    expect(confirmationAttemptOutcome(null, true)).toBe("success");
  });
  it("keeps waiting while email is not confirmed", () => {
    expect(
      confirmationAttemptOutcome(
        { code: "email_not_confirmed", message: "Email not confirmed" },
        false,
      ),
    ).toBe("wait");
    expect(isEmailNotConfirmedError({ message: "Please confirm your email" })).toBe(true);
  });
  it("backs off on rate limit instead of hammering", () => {
    expect(confirmationAttemptOutcome({ status: 429, message: "Too many requests" }, false)).toBe(
      "backoff",
    );
  });
  it("stops on wrong password / existing account instead of guessing", () => {
    expect(
      confirmationAttemptOutcome(
        { code: "invalid_credentials", message: "Invalid login credentials" },
        false,
      ),
    ).toBe("stop");
    expect(confirmationAttemptOutcome(null, false)).toBe("stop");
  });
  it("detects existing-account signup (no identities)", () => {
    expect(isExistingAccountSignup({ identities: [] })).toBe(true);
    expect(isExistingAccountSignup({ identities: [{}] })).toBe(false);
    expect(isExistingAccountSignup(null)).toBe(false);
  });
});
