import { z } from "zod";

/** Shape the classification model must return. The category is checked against the routing
 *  table by code (AC-2, AC-3); a free string here so an unknown id is detected, not a parse error. */
export const ClassifyOutput = z.object({
  category: z.string().min(1).max(60),
  // Lenient on the optional fields: a null summary or a "0.8" confidence must not throw away a valid category.
  summary: z.string().nullish().transform((s) => s ?? ""),
  confidence: z.coerce.number().min(0).max(1).catch(0.5),
});
export type ClassifyOutput = z.infer<typeof ClassifyOutput>;
