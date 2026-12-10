import { z } from "zod";
import { HandoffPacket, Intent } from "./handoff.js";

export const ModelCallRecord = z.object({
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  tokensIn: z.number().int().nonnegative(),
  tokensOut: z.number().int().nonnegative(),
  usd: z.number().nonnegative().nullable(),
  latencyMs: z.number().nonnegative(),
  droppedCitations: z.array(z.string()),
  error: z.string().optional(),
});
export type ModelCallRecord = z.infer<typeof ModelCallRecord>;

export const Trace = z.object({
  calls: z.array(ModelCallRecord),
  totals: z.object({
    calls: z.number().int(),
    tokensIn: z.number().int(),
    tokensOut: z.number().int(),
    usd: z.number().nullable(),
    latencyMs: z.number(),
  }),
  retrieved: z.array(z.object({ id: z.string(), score: z.number() })),
});
export type Trace = z.infer<typeof Trace>;

export const ToolOutcome = z.object({
  name: z.enum(["order_status", "password_reset"]),
  ok: z.boolean(),
  /** Safe-to-show summary of what the tool did (no tokens, e-mails masked). */
  summary: z.string(),
  refs: z.array(z.string()),
});
export type ToolOutcome = z.infer<typeof ToolOutcome>;

export const TurnResult = z.object({
  kind: z.enum(["answer", "action", "clarify", "handoff"]),
  intent: Intent,
  reply: z.string(),
  citations: z.array(z.string()),
  tool: ToolOutcome.optional(),
  handoff: HandoffPacket.optional(),
  trace: Trace,
});
export type TurnResult = z.infer<typeof TurnResult>;
