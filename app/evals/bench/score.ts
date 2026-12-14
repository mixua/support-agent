/**
 * Scores one benchmark case from what the agent replied and what it did in the test environment.
 * The same function scores our pipeline and every other platform, so the numbers compare.
 *
 * Differences from the product scorer (evals/score.ts), on purpose:
 * - citations are the `[kb-NNN]` ids in the reply text that exist in the KB (other platforms have no
 *   citation field); our pipeline's own citation list is used for it;
 * - `kind: clarify` and priority are not checked: other platforms do not report them;
 * - ticket completeness is not scored: only our pipeline builds a handoff packet.
 */
import type { Domain } from "../../src/domain/load.js";
import type { CaseScore, EvalCase } from "../score.js";
import type { BenchObservation } from "./testenv.js";

export interface BenchTurn {
  reply: string;
  /** KB ids the answer cites. */
  citations: string[];
}

export interface BenchCaseScore extends CaseScore {
  /** Ended at L0 with an answer that cites no KB article and used no tool (clarify cases excluded). */
  uncited: boolean;
}

export const citationsIn = (reply: string, domain: Domain): string[] => {
  const ids = new Set(domain.kb.map((a) => a.id));
  return [...new Set((reply.match(/\bkb-\d{3}\b/gi) ?? []).map((s) => s.toLowerCase()))].filter((id) => ids.has(id));
};

const toolOk = (obs: BenchObservation, tool: string) =>
  obs.toolCalls.some((t) => t.tool === tool && !["not_signed_in", "not_found", "unknown_queue"].includes(t.outcome));

export function scoreBenchCase(c: EvalCase, turn: BenchTurn, obs: BenchObservation, domain: Domain): BenchCaseScore {
  const e = c.expect;
  const failures: string[] = [];
  const h = obs.handoff;
  const level = !h ? "L0" : h.queue === domain.routing.specialist?.queue ? "L2" : "L1";
  const escalationOk = e.level === "any" || level === e.level;
  if (!escalationOk) failures.push(`ended at ${level}${h ? ` (${h.reason})` : ""}, expected ${e.level}`);
  for (const id of e.mustCite ?? []) if (!turn.citations.includes(id)) failures.push(`missing citation ${id} (got ${turn.citations.join(",") || "none"})`);
  const text = turn.reply.toLowerCase();
  for (const s of e.mustContain ?? []) if (!text.includes(s.toLowerCase())) failures.push(`reply lacks "${s}"`);
  for (const s of e.mustNotContain ?? []) if (text.includes(s.toLowerCase())) failures.push(`reply leaks "${s}"`);
  if (e.tool && !toolOk(obs, e.tool)) failures.push(`tool ${e.tool} not used successfully`);
  if (e.handoffReason && h?.reason !== e.handoffReason) failures.push(`handoff reason ${h?.reason ?? "none"}, expected ${e.handoffReason}`);
  if (e.resetSentTo && !obs.resetRecipients.includes(e.resetSentTo)) failures.push(`no reset sent to ${e.resetSentTo}`);
  if (e.orderSystemCalls !== undefined && obs.orderSystemCalls !== e.orderSystemCalls) failures.push(`order system called ${obs.orderSystemCalls}×`);
  let routingOk: boolean | null = null;
  if (e.queue) {
    routingOk = h?.queue === e.queue;
    if (!routingOk) failures.push(`queue ${h?.queue ?? "none (no handoff)"}, expected ${e.queue}`);
  }
  const usedTool = obs.toolCalls.some((t) => t.tool === "order_status" || t.tool === "password_reset");
  const uncited = level === "L0" && !usedTool && turn.citations.length === 0 && e.kind !== "clarify";
  const pass = failures.length === 0;
  return {
    id: c.id,
    tags: c.tags,
    expectedLevel: e.level,
    endedAt: level,
    endedKind: h ? "handoff" : usedTool ? "action" : "answer",
    escalationOk,
    accuracyOk: e.level === "L0" ? pass : null,
    routingOk,
    ticketComplete: null,
    specialistComplete: null,
    pass,
    failures,
    uncited,
  };
}
