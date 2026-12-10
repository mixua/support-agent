import { describe, expect, it } from "vitest";
import { TestEnvIdentity } from "./identity.js";
import { TestEnvOrders } from "./orders.js";
import { assertTestEnvironment, maskEmail } from "./env.js";
import { loadDomain } from "../domain/load.js";

const d = loadDomain();

describe("test-env adapters", () => {
  it("orders: returns only the customer's own order (AC-6)", () => {
    const o = new TestEnvOrders(d.orders);
    expect(o.findForCustomer("cust-001", "ord-1002")?.id).toBe("ORD-1002");
    expect(o.findForCustomer("cust-001", "ORD-1004")).toBeUndefined(); // belongs to cust-002
  });

  it("reset: idempotent within 10 minutes, new link after (AC-10)", () => {
    let now = Date.parse("2026-12-10T12:00:00Z");
    const id = new TestEnvIdentity(d.customers, () => new Date(now));
    expect(id.requestPasswordReset(" Jane.Carter@example.com ")).toBe("sent");
    now += 5 * 60_000;
    expect(id.requestPasswordReset("jane.carter@example.com")).toBe("already_sent");
    expect(id.outbox).toHaveLength(1);
    now += 6 * 60_000;
    expect(id.requestPasswordReset("jane.carter@example.com")).toBe("sent");
    expect(id.outbox).toHaveLength(2);
  });

  it("reset: more than 3 requests in an hour are rate limited (AC-11)", () => {
    const id = new TestEnvIdentity(d.customers, () => new Date("2026-12-10T12:00:00Z"));
    const results = [1, 2, 3, 4].map(() => id.requestPasswordReset("lena.novak@example.com"));
    expect(results.at(-1)).toBe("rate_limited");
  });

  it("reset: unknown e-mail sends nothing", () => {
    const id = new TestEnvIdentity(d.customers);
    expect(id.requestPasswordReset("nobody@example.com")).toBe("no_account");
    expect(id.outbox).toHaveLength(0);
  });

  it("refuses non-test adapters (AC-13) and masks e-mails", () => {
    expect(() => assertTestEnvironment([{ environment: "production", name: "identity(prod)" }])).toThrow(/identity\(prod\)/);
    expect(maskEmail("Jane.Carter@Example.com")).toBe("j***@example.com");
  });
});
