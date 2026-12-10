import { z } from "zod";

/**
 * The one handoff contract (AGENTS.md → Invariants). Used for L0 → L1, L1 → person and
 * L1 → L2. L0 fills what it knows; L1 adds category, priority and queue; L2 adds evidence.
 */
export const HANDOFF_SCHEMA_VERSION = 1 as const;

export const Level = z.enum(["L0", "L1", "L2"]);
export type Level = z.infer<typeof Level>;

export const HandoffReason = z.enum([
  "customer_requested", // the customer asked for a person
  "no_grounded_answer", // no KB article supports an answer
  "tool_failure", // a test-env system failed
  "policy_restricted", // a rule stopped self-service (e.g. reset rate limit)
  "model_error", // the model failed or returned an invalid shape
  "out_of_scope", // the request is outside what self-service may do
  "complex_issue", // L1 → L2: needs a specialist
]);
export type HandoffReason = z.infer<typeof HandoffReason>;

export const Intent = z.enum([
  "kb_question",
  "order_status",
  "password_reset",
  "human_request",
  "other",
]);
export type Intent = z.infer<typeof Intent>;

export const TranscriptTurn = z.object({
  role: z.enum(["customer", "assistant", "agent"]),
  text: z.string(),
  at: z.string(),
});
export type TranscriptTurn = z.infer<typeof TranscriptTurn>;

export const StepTried = z.object({
  step: z.enum(["kb_search", "model_answer", "grounding_gate", "tool_call", "clarify", "precheck", "classify", "route", "investigate", "escalate"]),
  detail: z.string(),
  outcome: z.enum(["ok", "failed", "dropped", "skipped"]),
  refs: z.array(z.string()).default([]),
});
export type StepTried = z.infer<typeof StepTried>;

export const Evidence = z.object({
  kind: z.enum(["kb_article", "tool_result", "log", "customer_statement", "system_record"]),
  ref: z.string(),
  excerpt: z.string().max(500),
});
export type Evidence = z.infer<typeof Evidence>;

export const AiCost = z.object({
  calls: z.number().int().nonnegative(),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
  usd: z.number().nonnegative().nullable(),
});
export type AiCost = z.infer<typeof AiCost>;

/**
 * L2 investigation (SPEC-2026-12-10-l2-specialist-context, AC-7, AC-8): what the records show,
 * built by code; `brief` and `by: "ai"` hypotheses are the only model-written parts.
 */
export const Investigation = z.object({
  scope: z.object({ ordersChecked: z.array(z.string()), systems: z.array(z.string()) }),
  findings: z.array(z.object({ kind: z.string(), title: z.string().max(240), refs: z.array(z.string()).min(1) })).min(1),
  timeline: z.array(z.object({ at: z.string(), event: z.string().max(240), ref: z.string().nullable() })).min(1),
  ruledOut: z.array(z.object({ cause: z.string(), why: z.string().max(240), refs: z.array(z.string()).min(1) })),
  hypotheses: z.array(
    z.object({
      text: z.string().max(300),
      refs: z.array(z.string()).min(1),
      likelihood: z.enum(["high", "medium", "low"]),
      by: z.enum(["rules", "ai"]),
    }),
  ),
  nextSteps: z.array(z.object({ text: z.string().max(240), refs: z.array(z.string()) })),
  /** AI-written specialist brief, clipped and labelled; never shown to the customer (AC-11). */
  brief: z.string().max(700).nullable(),
});
export type Investigation = z.infer<typeof Investigation>;

const MASKED_EMAIL = /^[^@\s]\*\*\*@[^@\s]+$/;

export const HandoffPacket = z.object({
  schemaVersion: z.literal(HANDOFF_SCHEMA_VERSION),
  id: z.string().min(1),
  createdAt: z.string(),
  from: Level,
  to: z.enum(["L1", "L2", "human"]),
  reason: HandoffReason,
  customer: z.object({
    id: z.string().nullable(),
    signedIn: z.boolean(),
    /** Always masked: `j***@example.com`. */
    emailMasked: z.string().regex(MASKED_EMAIL).nullable(),
    name: z.string().nullable(),
  }),
  classification: z.object({
    intent: Intent,
    confidence: z.number().min(0).max(1),
    /** Filled by L1 (step 2). */
    category: z.string().optional(),
    priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
    queue: z.string().optional(),
  }),
  summary: z.string().min(1).max(600),
  transcript: z.array(TranscriptTurn).min(1),
  stepsTried: z.array(StepTried),
  evidence: z.array(Evidence),
  openQuestions: z.array(z.string()),
  aiCost: AiCost,
  /** L2 only: required when `to` is `L2` (AC-7). */
  investigation: Investigation.optional(),
}).superRefine((p, ctx) => {
  if (p.to === "L2" && !p.investigation) ctx.addIssue({ code: "custom", path: ["investigation"], message: "an L2 packet needs an investigation" });
  if (p.investigation) {
    // AC-9: every ref the investigation reasons with must be a piece of evidence in the packet.
    const known = new Set(p.evidence.map((e) => e.ref));
    const inv = p.investigation;
    const refs = [...inv.hypotheses, ...inv.nextSteps, ...inv.ruledOut, ...inv.findings].flatMap((x) => x.refs);
    for (const t of inv.timeline) if (t.ref) refs.push(t.ref);
    const unknown = refs.filter((r) => !known.has(r));
    if (unknown.length) ctx.addIssue({ code: "custom", path: ["investigation"], message: `refs not in evidence: ${[...new Set(unknown)].join(", ")}` });
  }
});
export type HandoffPacket = z.infer<typeof HandoffPacket>;
