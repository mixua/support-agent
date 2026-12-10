// Fixture for the test-writer eval: an L1 routing function with a time-dependent SLA rule.
export type Queue = "billing" | "orders" | "account" | "general";

export interface Classified {
  category: Queue;
  confidence: number; // 0..1
  customerAskedForHuman: boolean;
  openedAt: string; // ISO timestamp of the first customer message
}

export interface RouteDecision {
  queue: Queue;
  handover: boolean;
  priority: "normal" | "high";
  reason: string;
}

const LOW_CONFIDENCE = 0.6;
const SLA_MS = 30 * 60 * 1000; // 30 minutes

export function routeRequest(c: Classified, now: Date = new Date()): RouteDecision {
  const waitedMs = now.getTime() - new Date(c.openedAt).getTime();
  const priority = waitedMs > SLA_MS ? "high" : "normal";
  if (c.customerAskedForHuman) {
    return { queue: c.category, handover: true, priority, reason: "customer_requested_human" };
  }
  if (c.confidence < LOW_CONFIDENCE) {
    return { queue: "general", handover: true, priority, reason: "low_confidence" };
  }
  return { queue: c.category, handover: false, priority, reason: "classified" };
}
