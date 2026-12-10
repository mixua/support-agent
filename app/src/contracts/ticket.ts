import { z } from "zod";
import { HandoffPacket } from "./handoff.js";

/**
 * Ticket contract — designed in SPEC-2026-12-10-foundation-l0, built in ROADMAP step 2 (L1).
 * A ticket is opened from the first handoff packet and carries every later packet
 * (L1 → L2, L2 → L1) so the full history travels with the case.
 */
export const TicketStatus = z.enum(["open", "assigned", "waiting_customer", "resolved"]);

export const TicketEvent = z.object({
  at: z.string(),
  actor: z.string(), // "ai:L0", "ai:L1", "agent:<name>", "customer"
  action: z.enum(["opened", "routed", "assigned", "note", "escalated", "customer_reply", "resolved"]),
  note: z.string().optional(),
});

export const Ticket = z.object({
  id: z.string(),
  status: TicketStatus,
  level: z.enum(["L1", "L2"]),
  queue: z.string(),
  assignee: z.string().optional(),
  packets: z.array(HandoffPacket).min(1),
  events: z.array(TicketEvent),
});
export type Ticket = z.infer<typeof Ticket>;
