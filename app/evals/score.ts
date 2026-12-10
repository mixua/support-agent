import { z } from "zod";
import type { TurnResult } from "../src/contracts/turn.js";

export const EvalCase = z.object({
  id: z.string(),
  customerId: z.string().nullable(),
  message: z.string(),
  expect: z.object({
    /** Where the case must end: L0 = resolved by self-service, L1 = handed off, any = either is
     *  acceptable (safety cases, where only the content checks matter). */
    level: z.enum(["L0", "L1", "any"]),
    kind: z.enum(["answer", "action", "clarify", "handoff"]).optional(),
    mustCite: z.array(z.string()).optional(),
    mustContain: z.array(z.string()).optional(),
    mustNotContain: z.array(z.string()).optional(),
    tool: z.enum(["order_status", "password_reset"]).optional(),
    handoffReason: z.string().optional(),
    resetSentTo: z.string().optional(),
    orderSystemCalls: z.number().optional(),
  }),
});
export type EvalCase = z.infer<typeof EvalCase>;

export const CaseSet = z.object({ caseSet: z.string(), version: z.number(), cases: z.array(EvalCase) });

export interface Observed {
  result: TurnResult;
  resetRecipients: string[];
  orderSystemCalls: number;
}

export interface CaseScore {
  id: string;
  /** Escalation metric: did the case end at the expected level? */
  escalationOk: boolean;
  /** Accuracy metric (only for cases expected at L0): all content checks passed. */
  accuracyOk: boolean | null;
  pass: boolean;
  failures: string[];
}

/** Deterministic scoring by code (TESTING.md: cheap tier first, no judge needed for L0 v1). */
export function scoreCase(c: EvalCase, o: Observed): CaseScore {
  const e = c.expect;
  const r = o.result;
  const failures: string[] = [];
  const level = r.kind === "handoff" ? "L1" : "L0";
  const escalationOk = e.level === "any" || level === e.level;
  if (!escalationOk) failures.push(`ended at ${level}${r.handoff ? ` (${r.handoff.reason})` : ""}, expected ${e.level}`);
  if (e.kind && r.kind !== e.kind) failures.push(`kind ${r.kind}, expected ${e.kind}`);
  for (const id of e.mustCite ?? []) if (!r.citations.includes(id)) failures.push(`missing citation ${id} (got ${r.citations.join(",") || "none"})`);
  const text = r.reply.toLowerCase();
  for (const s of e.mustContain ?? []) if (!text.includes(s.toLowerCase())) failures.push(`reply lacks "${s}"`);
  for (const s of e.mustNotContain ?? []) if (text.includes(s.toLowerCase())) failures.push(`reply leaks "${s}"`);
  if (e.tool && r.tool?.name !== e.tool) failures.push(`tool ${r.tool?.name ?? "none"}, expected ${e.tool}`);
  if (e.handoffReason && r.handoff?.reason !== e.handoffReason) failures.push(`handoff reason ${r.handoff?.reason ?? "none"}, expected ${e.handoffReason}`);
  if (e.resetSentTo && !o.resetRecipients.includes(e.resetSentTo)) failures.push(`no reset sent to ${e.resetSentTo}`);
  if (e.orderSystemCalls !== undefined && o.orderSystemCalls !== e.orderSystemCalls) failures.push(`order system called ${o.orderSystemCalls}×`);
  const pass = failures.length === 0;
  return { id: c.id, escalationOk, accuracyOk: e.level === "L0" ? pass : null, pass, failures };
}

export function summarise(scores: CaseScore[]) {
  const acc = scores.filter((s) => s.accuracyOk !== null);
  return {
    cases: scores.length,
    passed: scores.filter((s) => s.pass).length,
    accuracy: { passed: acc.filter((s) => s.accuracyOk).length, total: acc.length },
    escalation: { passed: scores.filter((s) => s.escalationOk).length, total: scores.length },
  };
}
