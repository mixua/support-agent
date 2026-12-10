import type { LLMProvider, LLMRequest, LLMResponse } from "./provider.js";
import { approxTokens } from "./provider.js";
import { tokenize } from "../kb/search.js";

/**
 * Offline stand-in model: keyword rules + the retrieval ranking. It lets the demo and CI run
 * without an API key (AC-21). It is not meant to be smart; a real model replaces it via config.
 */
export class OfflineProvider implements LLMProvider {
  readonly name = "offline";
  readonly model = "offline-heuristic-v1";
  /** Minimum BM25 score for the top article to count as an answer. */
  /** Share of the question's terms that must appear in the article. */
  constructor(private minScore = 3.5, private minCoverage = 0.4) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const out = this.decide(req);
    const text = JSON.stringify(out);
    return { text, model: this.model, tokensIn: approxTokens(req.system + req.user), tokensOut: approxTokens(text), usd: 0 };
  }

  private decide(req: LLMRequest) {
    const msg = req.context.message;
    const lower = msg.toLowerCase();
    if (/\b(human|person|real agent|representative|someone real|talk to (an? )?(agent|someone)|call me back|someone from your team)\b/.test(lower)) {
      return { intent: "human_request", answer: null, citations: [], tool: null, confidence: 0.9 };
    }
    if (/\b(forgot|reset|change)\b.*\bpassword\b|\bpassword\b.*\b(reset|forgot)\b|can'?t (sign|log) ?in/.test(lower)) {
      const email = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(msg)?.[0];
      return { intent: "password_reset", answer: null, citations: [], tool: { name: "password_reset", args: email ? { email } : {} }, confidence: 0.85 };
    }
    const orderId = /\bORD-\d{4}\b/i.exec(msg)?.[0]?.toUpperCase();
    if (orderId || /\b(where('?s| is) my (order|parcel|package)|order status|status of my orders?|my (other |recent )?orders|track(ing)? my)\b/.test(lower)) {
      return { intent: "order_status", answer: null, citations: [], tool: { name: "order_status", args: orderId ? { orderId } : {} }, confidence: 0.85 };
    }
    const best = [...req.context.articles].sort(
      (a, b) => (req.context.retrievalScores[b.id] ?? 0) - (req.context.retrievalScores[a.id] ?? 0),
    )[0];
    if (!best || (req.context.retrievalScores[best.id] ?? 0) < this.minScore || coverage(msg, best) < this.minCoverage) {
      return { intent: "kb_question", answer: null, citations: [], tool: null, confidence: 0.3 };
    }
    return { intent: "kb_question", answer: extract(best.body, msg), citations: [best.id], tool: null, confidence: 0.6 };
  }
}

function coverage(question: string, a: { title: string; body: string }): number {
  const terms = new Set(tokenize(a.title + " " + a.body));
  const q = [...new Set(tokenize(question))];
  return q.length ? q.filter((t) => terms.has(t)).length / q.length : 0;
}

/** Picks the two sentences/bullets of the article that overlap the question most. */
function extract(body: string, question: string): string {
  const q = new Set(tokenize(question));
  const parts = body
    .replace(/\*\*/g, "")
    .split(/\n+|(?<=\.)\s+/)
    .map((s) => s.replace(/^[-\d.]+\s*/, "").trim())
    .filter((s) => s.length > 20);
  const scored = parts.map((s, i) => ({ s, i, score: tokenize(s).filter((t) => q.has(t)).length }));
  const top = scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 2).sort((a, b) => a.i - b.i);
  return top.map((t) => t.s).join(" ");
}
