import type { Clock } from "./env.js";
import { systemClock } from "./env.js";

export interface AuditEntry {
  at: string;
  tool: string;
  /** Arguments as logged: e-mails masked, no secrets. */
  args: Record<string, string>;
  outcome: string;
  customerId: string | null;
}

/** AC-12: every tool call is recorded; the demo prints this log. */
export class AuditLog {
  readonly entries: AuditEntry[] = [];
  constructor(private clock: Clock = systemClock) {}
  record(e: Omit<AuditEntry, "at">): void {
    this.entries.push({ at: this.clock().toISOString(), ...e });
  }
}
