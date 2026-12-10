import { z } from "zod";

/** Shape of the L2 brief call. Lenient on extras; refs are grounded by code (AC-9). */
export const BriefOutput = z.object({
  brief: z.string().nullish().transform((s) => s ?? ""),
  hypotheses: z
    .array(
      z.object({
        text: z.string().min(1),
        refs: z.array(z.string()).default([]),
        likelihood: z.enum(["high", "medium", "low"]).catch("medium"),
      }),
    )
    .default([])
    .catch([]),
});
export type BriefOutput = z.infer<typeof BriefOutput>;
