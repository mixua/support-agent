import { z } from "zod";
import { Intent } from "../contracts/handoff.js";

/** Shape the model must return. Tool name is a free string here so an unknown tool is
 *  detected and refused by the allow-list (AC-19) rather than lost as a parse error. */
export const ModelOutput = z.object({
  intent: Intent,
  answer: z.string().nullable(),
  citations: z.array(z.string()).default([]),
  tool: z
    .object({ name: z.string(), args: z.record(z.string(), z.unknown()).default({}) })
    .nullable()
    .default(null),
  confidence: z.number().min(0).max(1).default(0.5),
});
export type ModelOutput = z.infer<typeof ModelOutput>;

/** Allow-listed tools and their argument schemas. Unknown keys are dropped, never used. */
export const ToolArgs = {
  order_status: z.object({ orderId: z.string().regex(/^ORD-\d{4}$/i).optional() }),
  password_reset: z.object({ email: z.string().email().optional() }),
} as const;
export type ToolName = keyof typeof ToolArgs;
export const isAllowedTool = (n: string): n is ToolName => Object.hasOwn(ToolArgs, n);

/** Pulls the first JSON object out of a completion (models sometimes wrap it in prose/fences). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(text.slice(start, end + 1));
}
