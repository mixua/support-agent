import type { HandoffPacket } from "../contracts/handoff.js";
import type { Ticket } from "../contracts/ticket.js";

/** The packet the specialist works from: the latest L1 → L2 packet. Follow-up turns after the
 *  escalation append L1 packets to the ticket, so `packets.at(-1)` is not it (AC-17). */
export const specialistPacket = (t: Ticket | undefined) => t?.packets.filter((p) => p.to === "L2").at(-1);

/** Phrases that would send the specialist back to the customer (AC-10). */
const ASKS_CUSTOMER = /\b(ask|request|contact)\b[^.]{0,40}\bcustomer\b[^.]{0,40}\b(for|to (send|provide|confirm|share))\b|\bcustomer (should|must|needs? to) (send|provide|confirm|share)\b/i;

/**
 * The one check for the ROADMAP L2 criterion (AC-8): returns the required fields the packet lacks.
 * Used by tests, the eval scorer and the demo. Empty array = the specialist can continue from it.
 */
export function specialistPacketGaps(p: HandoffPacket | undefined): string[] {
  if (!p) return ["packet"];
  const inv = p.investigation;
  const steps = new Set(p.stepsTried.map((s) => s.step));
  const known = new Set(p.evidence.map((e) => e.ref));
  const gaps: string[] = [];
  const need = (ok: unknown, name: string) => {
    if (!ok) gaps.push(name);
  };
  need(p.to === "L2", "addressed to L2");
  need(p.summary.trim(), "summary");
  need(p.classification.category && p.classification.queue && p.classification.priority, "classification with queue");
  need(p.transcript.some((t) => t.role === "customer"), "transcript");
  need(steps.has("classify") && steps.has("route"), "L1 steps tried");
  need(steps.has("investigate") && steps.has("escalate"), "L2 steps tried");
  need(p.stepsTried.findIndex((s) => s.step === "classify") > 0, "L0 steps tried"); // L0 steps come before L1's classify
  need(p.evidence.some((e) => e.kind === "system_record" && e.ref), "evidence with source refs");
  need(inv && inv.findings.length, "findings");
  need(inv && inv.timeline.length >= 2 && inv.timeline.every((t, i, a) => i === 0 || a[i - 1]!.at <= t.at), "timeline (sorted)");
  need(inv && inv.ruledOut.length, "ruled-out causes");
  need(inv && inv.hypotheses.length, "hypotheses");
  need(inv && inv.nextSteps.length, "next steps");
  need(p.openQuestions.length, "open questions");
  need(p.aiCost.calls >= 1, "AI cost");
  if (inv) {
    const refs = [...inv.findings, ...inv.ruledOut, ...inv.hypotheses, ...inv.nextSteps].flatMap((x) => x.refs);
    need(refs.every((r) => known.has(r)), "refs that exist in the evidence");
    need(![...inv.nextSteps.map((s) => s.text), ...p.openQuestions].some((t) => ASKS_CUSTOMER.test(t)), "no question back to the customer");
  }
  return gaps;
}
