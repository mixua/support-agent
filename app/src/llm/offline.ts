import type { BriefContext, ClassifyContext, LLMProvider, LLMRequest, LLMResponse, TurnContext } from "./provider.js";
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
    const ctx = req.context;
    const out = ctx.task === "l1_classify" ? classify(ctx) : ctx.task === "l2_brief" ? brief(ctx) : this.decide(req, ctx);
    const text = JSON.stringify(out);
    return { text, model: this.model, tokensIn: approxTokens(req.system + req.user), tokensOut: approxTokens(text), usd: 0 };
  }

  private decide(_req: LLMRequest, ctx: TurnContext) {
    const msg = ctx.message;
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
    const best = [...ctx.articles].sort(
      (a, b) => (ctx.retrievalScores[b.id] ?? 0) - (ctx.retrievalScores[a.id] ?? 0),
    )[0];
    if (!best || (ctx.retrievalScores[best.id] ?? 0) < this.minScore || coverage(msg, best) < this.minCoverage) {
      return { intent: "kb_question", answer: null, citations: [], tool: null, confidence: 0.3 };
    }
    return { intent: "kb_question", answer: extract(best.body, msg), citations: [best.id], tool: null, confidence: 0.6 };
  }
}

/**
 * L1 stand-in: the category whose keyword hints match most words of the customer's LATEST message
 * (ties → table order). Earlier turns count only when the latest message names no topic (a bare
 * "a person please"), newest first — so a topic switch is not outvoted by the conversation so far.
 */
function classify(ctx: ClassifyContext) {
  const earlier = ctx.customerTexts.at(-1) === ctx.message ? ctx.customerTexts.slice(0, -1) : ctx.customerTexts;
  let best = { id: ctx.fallback, score: 0 };
  for (const text of [ctx.message, ...[...earlier].reverse()]) {
    best = topCategory(text, ctx);
    if (best.score) break;
  }
  const need = ctx.message.replace(/\s+/g, " ").trim().slice(0, 160);
  return { category: best.id, summary: `Customer wrote: "${need}"`, confidence: best.score ? Math.min(0.9, 0.5 + 0.1 * best.score) : 0.4 };
}

function topCategory(text: string, ctx: ClassifyContext): { id: string; score: number } {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let best = { id: ctx.fallback, score: 0 };
  for (const c of ctx.categories) {
    const hints = new Set(c.offlineHints.map((h) => h.toLowerCase()));
    const score = words.filter((w) => hints.has(w)).length;
    if (score > best.score) best = { id: c.id, score };
  }
  return best;
}

/** L2 stand-in: a brief stitched from the code findings; adds no hypotheses of its own. */
function brief(ctx: BriefContext) {
  return { brief: `Records show: ${ctx.findings.join("; ")}. Most likely: ${ctx.hypotheses[0] ?? "see findings"}`.slice(0, 600), hypotheses: [] };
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
