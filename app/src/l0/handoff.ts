import { randomUUID } from "node:crypto";
import {
  HANDOFF_SCHEMA_VERSION,
  HandoffPacket,
  type Evidence,
  type HandoffReason,
  type Intent,
  type StepTried,
  type TranscriptTurn,
} from "../contracts/handoff.js";
import type { Trace } from "../contracts/turn.js";
import type { Customer } from "../domain/load.js";
import { maskEmail } from "../adapters/env.js";

const REASON_TEXT: Record<HandoffReason, string> = {
  customer_requested: "the customer asked for a person",
  no_grounded_answer: "no knowledge-base article answers the question",
  tool_failure: "a self-service system failed",
  policy_restricted: "a self-service limit was reached",
  model_error: "the AI assistant could not produce a valid response",
  out_of_scope: "the request is outside self-service",
  complex_issue: "the issue needs a specialist",
};

const OPEN_QUESTIONS: Partial<Record<HandoffReason, string[]>> = {
  no_grounded_answer: ["Does the KB need an article for this question?"],
  policy_restricted: ["Is the repeated reset activity legitimate, or should the account be reviewed?"],
  model_error: ["Re-check the customer's request manually."],
};

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

/** Builds a packet that validates against the shared contract (AC-15). Summary is templated. */
export function buildHandoff(opts: {
  reason: HandoffReason;
  intent: Intent;
  confidence: number;
  customer: Customer | null;
  transcript: TranscriptTurn[];
  stepsTried: StepTried[];
  evidence: Evidence[];
  trace: Trace;
  now: Date;
  id?: string;
}): HandoffPacket {
  const last = [...opts.transcript].reverse().find((t) => t.role === "customer")?.text ?? "";
  const tried = opts.stepsTried.map((s) => `${s.step.replace("_", " ")}: ${s.outcome}`).join("; ") || "nothing";
  const who = opts.customer ? `${opts.customer.name} (signed in)` : "Anonymous customer";
  const summary = clip(
    `${who} asked: "${clip(last.replace(/\s+/g, " "), 220)}". Intent: ${opts.intent}. ` +
      `L0 tried: ${tried}. Handed over because ${REASON_TEXT[opts.reason]}.`,
    600,
  );
  return HandoffPacket.parse({
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    id: opts.id ?? `HO-${randomUUID().slice(0, 8)}`,
    createdAt: opts.now.toISOString(),
    from: "L0",
    to: opts.reason === "customer_requested" ? "human" : "L1",
    reason: opts.reason,
    customer: {
      id: opts.customer?.id ?? null,
      signedIn: !!opts.customer,
      emailMasked: opts.customer ? maskEmail(opts.customer.email) : null,
      name: opts.customer?.name ?? null,
    },
    classification: { intent: opts.intent, confidence: opts.confidence },
    summary,
    transcript: opts.transcript,
    stepsTried: opts.stepsTried,
    evidence: opts.evidence,
    openQuestions: OPEN_QUESTIONS[opts.reason] ?? [],
    aiCost: {
      calls: opts.trace.totals.calls,
      tokensIn: opts.trace.totals.tokensIn,
      tokensOut: opts.trace.totals.tokensOut,
      usd: opts.trace.totals.usd,
    },
  });
}
