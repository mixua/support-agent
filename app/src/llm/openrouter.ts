import type { LLMProvider, LLMRequest, LLMResponse } from "./provider.js";

export const DEFAULT_OPENROUTER_MODEL = "anthropic/claude-haiku-4.5";

/** OpenRouter chat completions. `fetchImpl` is injectable so tests never hit the network. */
export class OpenRouterProvider implements LLMProvider {
  readonly name = "openrouter";
  constructor(
    private apiKey: string,
    readonly model: string = DEFAULT_OPENROUTER_MODEL,
    private fetchImpl: typeof fetch = fetch,
    private timeoutMs = 30_000,
  ) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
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
    return {
      text,
      model: data.model ?? this.model,
      tokensIn: data.usage?.prompt_tokens ?? 0,
      tokensOut: data.usage?.completion_tokens ?? 0,
      usd: typeof data.usage?.cost === "number" ? data.usage.cost : null,
    };
  }
}
