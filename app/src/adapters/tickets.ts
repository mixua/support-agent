import type { HandoffPacket } from "../contracts/handoff.js";
import { Ticket } from "../contracts/ticket.js";
import type { AuditLog } from "./audit.js";
import type { Clock, EnvironmentBound } from "./env.js";
import { systemClock } from "./env.js";

export interface OpenTicketInput {
  /** Idempotency key: one open ticket per conversation (L1 AC-12). */
  conversationId: string | null;
  customerId: string | null;
  queue: string;
  /** Packets to attach, oldest first (L0 packet, then the L1 packet). */
  packets: HandoffPacket[];
  routedNote: string;
  /** On a repeat handoff, move the open ticket to `queue` if it differs (false for the fallback
   *  category, so "a person, please" never pulls a ticket out of a specialist queue). Default true. */
  reroute?: boolean;
}

export interface TicketsAdapter extends EnvironmentBound {
  openOrUpdate(input: OpenTicketInput): { ticket: Ticket; created: boolean };
  get(id: string): Ticket | undefined;
  /** L2 (SPEC-2026-12-10-l2-specialist-context AC-2): level L2, specialist queue, packet appended, `escalated` event. */
  escalate(input: { ticketId: string; queue: string; packet: HandoffPacket; note: string }): Ticket;
  /** Adds a `note` event (e.g. the L2 pre-check found nothing). */
  note(ticketId: string, actor: string, note: string): Ticket;
  inQueue(queue: string): Ticket[];
}

/** Test-environment ticket queues, in memory. Every call is audited (L1 AC-13). */
export class TestEnvTickets implements TicketsAdapter {
  readonly environment = "test" as const;
  readonly name = "tickets(test)";
  readonly tickets: Ticket[] = [];
  private byConversation = new Map<string, string>();
  private seq = 1000;

  constructor(private audit: AuditLog, private clock: Clock = systemClock) {}

  openOrUpdate(input: OpenTicketInput): { ticket: Ticket; created: boolean } {
    const at = this.clock().toISOString();
    // Reuse is bound to the customer too, so a conversation id can never reach another customer's ticket.
    const key = input.conversationId ? `${input.customerId ?? "anonymous"}:${input.conversationId}` : null;
    const existingId = key ? this.byConversation.get(key) : undefined;
    const existing = existingId ? this.get(existingId) : undefined;
    if (existing && existing.status !== "resolved") {
      // Same conversation handed off again: keep one ticket, append the new packets.
      const known = new Set(existing.packets.map((p) => p.id));
      // An escalated ticket stays with the specialist (L2 AC-17).
      const moved = existing.level !== "L2" && input.reroute !== false && input.queue !== existing.queue;
      const next = Ticket.parse({
        ...existing,
        queue: moved ? input.queue : existing.queue,
        packets: [...existing.packets, ...input.packets.filter((p) => !known.has(p.id))],
        events: [
          ...existing.events,
          { at, actor: "ai:L1", action: "note", note: `handed off again: ${input.routedNote}` },
          ...(moved ? [{ at, actor: "ai:L1", action: "routed", note: `moved from ${existing.queue}: ${input.routedNote}` }] : []),
        ],
      });
      Object.assign(existing, next);
      this.audit.record({ tool: "ticket_update", args: { ticket: existing.id, queue: existing.queue }, outcome: moved ? "packet added, re-routed" : "packet added", customerId: input.customerId });
      return { ticket: existing, created: false };
    }
    const ticket = Ticket.parse({
      id: `T-${++this.seq}`,
      status: "open",
      level: "L1",
      queue: input.queue,
      packets: input.packets,
      events: [
        { at, actor: "ai:L0", action: "opened" },
        { at, actor: "ai:L1", action: "routed", note: input.routedNote },
      ],
    });
    this.tickets.push(ticket);
    if (key) this.byConversation.set(key, ticket.id);
    this.audit.record({ tool: "ticket_open", args: { ticket: ticket.id, queue: ticket.queue }, outcome: "opened", customerId: input.customerId });
    return { ticket, created: true };
  }

  get(id: string): Ticket | undefined {
    return this.tickets.find((t) => t.id === id);
  }

  private must(id: string): Ticket {
    const t = this.get(id);
    if (!t) throw new Error(`unknown ticket ${id}`);
    return t;
  }

  escalate(input: { ticketId: string; queue: string; packet: HandoffPacket; note: string }): Ticket {
    const t = this.must(input.ticketId);
    const at = this.clock().toISOString();
    const next = Ticket.parse({
      ...t,
      level: "L2",
      queue: input.queue,
      packets: [...t.packets, input.packet],
      events: [...t.events, { at, actor: "ai:L2", action: "escalated", note: input.note }],
    });
    Object.assign(t, next);
    this.audit.record({ tool: "ticket_escalate", args: { ticket: t.id, queue: t.queue }, outcome: "escalated to L2", customerId: t.packets[0]?.customer.id ?? null });
    return t;
  }

  note(ticketId: string, actor: string, note: string): Ticket {
    const t = this.must(ticketId);
    const next = Ticket.parse({ ...t, events: [...t.events, { at: this.clock().toISOString(), actor, action: "note", note }] });
    Object.assign(t, next);
    this.audit.record({ tool: "ticket_note", args: { ticket: t.id, actor }, outcome: "note added", customerId: t.packets[0]?.customer.id ?? null });
    return t;
  }

  inQueue(queue: string): Ticket[] {
    return this.tickets.filter((t) => t.queue === queue && t.status !== "resolved");
  }
}
