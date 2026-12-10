import type { KbArticle } from "../domain/load.js";

/** Structured view of the turn, for providers that do not read prose (offline stand-in). */
export interface TurnContext {
  task?: "l0_turn";
  message: string;
  signedIn: boolean;
  articles: Pick<KbArticle, "id" | "title" | "body">[];
  retrievalScores: Record<string, number>;
}

/** Structured view of an L1 classification request (offline stand-in). */
export interface ClassifyContext {
  task: "l1_classify";
  /** The customer's latest message. */
  message: string;
  /** All customer turns of the conversation, oldest first. */
  customerTexts: string[];
  categories: { id: string; offlineHints: string[] }[];
  fallback: string;
}

/** Structured view of an L2 brief request (offline stand-in). */
export interface BriefContext {
  task: "l2_brief";
  /** The customer's latest message (unused by the stand-in; keeps the context shape uniform). */
  message: string;
  findings: string[];
  hypotheses: string[];
}

export interface LLMRequest {
  system: string;
  user: string;
  promptVersion: string;
  maxTokens: number;
  context: TurnContext | ClassifyContext | BriefContext;
}

export interface LLMResponse {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  /** null when the provider does not report cost. */
  usd: number | null;
}

/** The single LLM seam (AGENTS.md → Invariants). Tests inject a scripted provider. */
export interface LLMProvider {
  readonly name: string;
  readonly model: string;
  complete(req: LLMRequest): Promise<LLMResponse>;
}

export const approxTokens = (s: string) => Math.ceil(s.length / 4);
