import { describe, expect, it } from "vitest";
import { HandoffPacket, Ticket } from "./index.js";
import { buildHandoff } from "../l0/handoff.js";
import { loadDomain } from "../domain/load.js";

const trace = { calls: [], retrieved: [], totals: { calls: 1, tokensIn: 900, tokensOut: 60, usd: 0.001, latencyMs: 800 } };

describe("handoff contract", () => {
  const jane = loadDomain().customers[0]!;
  const packet = buildHandoff({
    reason: "no_grounded_answer",
    intent: "kb_question",
    confidence: 0.3,
    customer: jane,
    transcript: [{ role: "customer", text: "x".repeat(2000), at: "2026-12-10T12:00:00Z" }],
    stepsTried: [{ step: "kb_search", detail: "top 3", outcome: "ok", refs: ["kb-001"] }],
    evidence: [],
    trace,
    now: new Date("2026-12-10T12:00:00Z"),
  });

  it("packet validates, masks the e-mail and caps the summary at 600 chars", () => {
    expect(HandoffPacket.safeParse(packet).success).toBe(true);
    expect(packet.customer.emailMasked).toBe("j***@example.com");
    expect(packet.summary.length).toBeLessThanOrEqual(600);
    expect(packet.aiCost).toEqual({ calls: 1, tokensIn: 900, tokensOut: 60, usd: 0.001 });
  });

  it("L2 AC-7: a packet to L2 needs an investigation whose refs exist in the evidence", () => {
    const toL2 = { ...packet, from: "L1", to: "L2", reason: "complex_issue" };
    expect(HandoffPacket.safeParse(toL2).success).toBe(false);
    const investigation = {
      scope: { ordersChecked: ["ORD-1"], systems: ["payments"] },
      findings: [{ kind: "duplicate_charge", title: "ORD-1 charged twice", refs: ["ORD-1"] }],
      timeline: [{ at: "2026-12-09", event: "placed", ref: "ORD-1" }],
      ruledOut: [],
      hypotheses: [{ text: "double submit", refs: ["ORD-1"], likelihood: "high", by: "rules" }],
      nextSteps: [{ text: "refund", refs: ["ORD-1"] }],
      brief: null,
    };
    const evidence = [{ kind: "system_record", ref: "ORD-1", excerpt: "order" }];
    expect(HandoffPacket.safeParse({ ...toL2, evidence, investigation }).success).toBe(true);
    expect(HandoffPacket.safeParse({ ...toL2, evidence: [], investigation }).success).toBe(false);
  });

  it("rejects an unmasked e-mail", () => {
    const bad = { ...packet, customer: { ...packet.customer, emailMasked: "jane.carter@example.com" } };
    expect(HandoffPacket.safeParse(bad).success).toBe(false);
  });

  it("a ticket can be opened from an L0 packet (contract for step 2)", () => {
    const t = Ticket.safeParse({
      id: "T-1", status: "open", level: "L1", queue: "billing", packets: [packet],
      events: [{ at: packet.createdAt, actor: "ai:L0", action: "opened" }],
    });
    expect(t.success).toBe(true);
  });
});
