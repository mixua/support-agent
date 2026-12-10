import type { SupportTurn, Trace } from "./contracts/turn.js";
import type { L0Agent, TurnInput } from "./l0/agent.js";
import type { L1Agent } from "./l1/agent.js";
import type { Domain } from "./domain/load.js";
import { handoverReply } from "./l1/replies.js";

export type { SupportTurn };

export interface SupportInput extends TurnInput {
  /** One ticket per conversation (L1 AC-12). Null → every handoff opens a new ticket. */
  conversationId?: string | null;
}

function addCall(trace: Trace, call: Trace["calls"][number]): Trace {
  const calls = [...trace.calls, call];
  return {
    ...trace,
    calls,
    totals: {
      calls: calls.length,
      tokensIn: calls.reduce((s, c) => s + c.tokensIn, 0),
      tokensOut: calls.reduce((s, c) => s + c.tokensOut, 0),
      usd: calls.some((c) => c.usd === null) ? null : calls.reduce((s, c) => s + (c.usd ?? 0), 0),
      latencyMs: calls.reduce((s, c) => s + c.latencyMs, 0),
    },
  };
}

/** L0 → L1: L0 answers what it can; every L0 handoff is classified, routed and ticketed. */
export class SupportPipeline {
  constructor(private l0: L0Agent, private l1: L1Agent, private domain: Domain) {}

  async handle(input: SupportInput): Promise<SupportTurn> {
    const turn = await this.l0.handle(input);
    if (turn.kind !== "handoff" || !turn.handoff) return turn;
    let r: Awaited<ReturnType<L1Agent["handle"]>>;
    try {
      r = await this.l1.handle({ packet: turn.handoff, conversationId: input.conversationId ?? null });
    } catch (err) {
      // Failure contract: the customer is still handed over (L0 packet and reply stand); the
      // failure is visible in the trace for the operator.
      const note = `L1 failed: ${err instanceof Error ? err.message.slice(0, 160) : "error"}`;
      return { ...turn, handoff: { ...turn.handoff, openQuestions: [...turn.handoff.openQuestions, note] } };
    }
    const team = this.domain.routing.categories.find((c) => c.queue === r.ticket.queue)?.queueLabel ?? r.category.queueLabel;
    return {
      ...turn,
      reply: handoverReply({ ticketId: r.ticket.id, team, hours: this.domain.info.supportHours, customerAsked: r.packet.reason === "customer_requested" }),
      handoff: r.packet,
      ticket: r.ticket,
      trace: addCall(turn.trace, r.call), // AC-16
    };
  }
}
