import { z } from "zod";

/** Shape the classification model must return. The category is checked against the routing
 *  table by code (AC-2, AC-3); a free string here so an unknown id is detected, not a parse error. */
export const ClassifyOutput = z.object({
  category: z.string().min(1).max(60),
  summary: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.5),
});
export type ClassifyOutput = z.infer<typeof ClassifyOutput>;
