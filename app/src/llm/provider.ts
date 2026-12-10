import type { KbArticle } from "../domain/load.js";

/** Structured view of the turn, for providers that do not read prose (offline stand-in). */
export interface TurnContext {
  message: string;
  signedIn: boolean;
  articles: Pick<KbArticle, "id" | "title" | "body">[];
  retrievalScores: Record<string, number>;
}

export interface LLMRequest {
  system: string;
  user: string;
  promptVersion: string;
  maxTokens: number;
  context: TurnContext;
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
