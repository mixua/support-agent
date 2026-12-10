import type { LLMProvider, LLMRequest, LLMResponse } from "./provider.js";

/**
 * Cheapest model that met every acceptance gate in a measured run (CI run 48607400552, 2 runs:
 * routing 91.7% on l1, human request → person 100%, false escalations 0%, ~$0.00035/request,
 * about 4x cheaper than anthropic/claude-haiku-4.5). Override with LLM_MODEL.
 */
export const DEFAULT_OPENROUTER_MODEL = "google/gemini-3.1-flash-lite";

/**
 * Hard spend cap shared by every provider instance of one process (one eval run, one demo server).
 * Once the cost OpenRouter reported reaches the limit, further calls fail before the network.
 */
export class SpendGuard {
  spentUsd = 0;
  constructor(readonly limitUsd: number) {}
  check(): void {
    if (this.spentUsd >= this.limitUsd) {
      throw new Error(`LLM budget reached: $${this.spentUsd.toFixed(4)} of $${this.limitUsd} (LLM_BUDGET_USD)`);
    }
  }
  add(usd: number | null): void {
    if (usd !== null) this.spentUsd += usd;
  }
}

/** OpenRouter chat completions. `fetchImpl` is injectable so tests never hit the network. */
export class OpenRouterProvider implements LLMProvider {
  readonly name = "openrouter";
  constructor(
    private apiKey: string,
    readonly model: string = DEFAULT_OPENROUTER_MODEL,
    private fetchImpl: typeof fetch = fetch,
    private timeoutMs = 30_000,
    private guard?: SpendGuard,
  ) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
    this.guard?.check();
    const res = await this.fetchImpl("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json", "x-title": "support-agent-demo" },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens,
        temperature: 0,
        response_format: { type: "json_object" },
        usage: { include: true },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new Error("OpenRouter: empty completion");
    const usd = typeof data.usage?.cost === "number" ? data.usage.cost : null;
    this.guard?.add(usd);
    return {
      text,
      model: data.model ?? this.model,
      tokensIn: data.usage?.prompt_tokens ?? 0,
      tokensOut: data.usage?.completion_tokens ?? 0,
      usd,
    };
  }
}
