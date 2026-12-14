import { tokenize } from "../kb/search.js";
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

const CLAIMS = [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, /\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi, /\b[a-z]{2,}-\d+\b/gi, /\d+(?:[.,]\d+)*/g];
const FILLER = new Set(["please", "note", "according", "regarding", "thank", "thanks"]);
/** Share of the answer's content words that must occur in the cited articles (live Gemini answers ≥ 0.71; fabricated ≤ 0.50). */
export const MIN_COVERAGE = 0.6;

const norm = (t: string) => t.toLowerCase().replace(/,(?=\d{3}\b)/g, "").replace(/[.,]+$/, "");
const claimsOf = (text: string) => new Set(CLAIMS.flatMap((r) => text.match(r) ?? []).map(norm));

/**
 * Content check on top of the citation: every number, e-mail, domain and ID in the answer must occur in
 * the cited articles (id, title, body; `extra` = support hours, portal name), and most content words
 * must too. A subtle meaning change (a negation, "per seat per year" → "per year") still passes.
 */
export function contentCheck(answer: string, cited: { id: string; title: string; body: string }[], extra = ""): { ok: true } | { ok: false; reason: string } {
  const src = `${cited.map((a) => `${a.id} ${a.title} ${a.body}`).join("\n")}\n${extra}`;
  const known = claimsOf(src);
  const unknown = [...claimsOf(answer)].filter((c) => !known.has(c));
  if (unknown.length) return { ok: false, reason: `content check: not in the cited articles: ${unknown.slice(0, 5).join(", ")}` };
  const have = new Set(tokenize(src));
  const words = tokenize(answer).filter((t) => !/^\d+$/.test(t) && !FILLER.has(t));
  const coverage = words.length ? words.filter((t) => have.has(t)).length / words.length : 1;
  if (coverage < MIN_COVERAGE) return { ok: false, reason: `content check: only ${Math.round(coverage * 100)}% of the answer's words are in the cited articles (min ${MIN_COVERAGE * 100}%)` };
  return { ok: true };
}
