import { randomBytes } from "node:crypto";
import type { Customer } from "../domain/load.js";
import type { Clock, EnvironmentBound } from "./env.js";
import { normaliseEmail, systemClock } from "./env.js";

export type ResetStatus = "sent" | "already_sent" | "no_account" | "rate_limited";

export interface IdentityAdapter extends EnvironmentBound {
  requestPasswordReset(email: string): ResetStatus;
}

export interface OutboxMail {
  to: string;
  subject: string;
  /** The reset token lives only here (the test-env mailbox), never in replies or logs. */
  token: string;
  sentAt: string;
}

export const RESET_REUSE_WINDOW_MS = 10 * 60_000; // AC-10
export const RESET_RATE_WINDOW_MS = 60 * 60_000; // AC-11
export const RESET_RATE_LIMIT = 3;

/** Test-environment identity provider with an in-memory mailbox. */
export class TestEnvIdentity implements IdentityAdapter {
  readonly environment = "test" as const;
  readonly name = "identity(test)";
  readonly outbox: OutboxMail[] = [];
  private requests = new Map<string, number[]>();

  constructor(private customers: Customer[], private clock: Clock = systemClock) {}

  requestPasswordReset(rawEmail: string): ResetStatus {
    const email = normaliseEmail(rawEmail);
    const now = this.clock().getTime();
    const recent = (this.requests.get(email) ?? []).filter((t) => now - t < RESET_RATE_WINDOW_MS);
    recent.push(now);
    this.requests.set(email, recent);
    if (recent.length > RESET_RATE_LIMIT) return "rate_limited";

    const account = this.customers.find((c) => normaliseEmail(c.email) === email);
    if (!account) return "no_account";

    const last = [...this.outbox].reverse().find((m) => m.to === email);
    if (last && now - Date.parse(last.sentAt) < RESET_REUSE_WINDOW_MS) return "already_sent";

    this.outbox.push({
      to: email,
      subject: "Reset your password",
      token: randomBytes(16).toString("hex"),
      sentAt: new Date(now).toISOString(),
    });
    return "sent";
  }
}
