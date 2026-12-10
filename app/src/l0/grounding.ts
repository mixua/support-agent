/**
 * Mechanical grounding gate (AGENTS.md → Invariants): an answer survives only with at least one
 * citation to an article that was actually supplied to the model (AC-2, AC-3).
 */
export interface GateResult {
  pass: boolean;
  kept: string[];
  dropped: string[];
}

export function groundingGate(citations: string[], suppliedIds: string[], answer: string | null): GateResult {
  const supplied = new Set(suppliedIds);
  const unique = [...new Set(citations.map((c) => c.trim()))];
  const kept = unique.filter((c) => supplied.has(c));
  const dropped = unique.filter((c) => !supplied.has(c));
  return { pass: !!answer && answer.trim().length > 0 && kept.length > 0, kept, dropped };
}
