import type { LLMProvider, LLMRequest, LLMResponse } from "./provider.js";
import type { SpendGuard } from "./openrouter.js";

/**
 * Any server that speaks the OpenAI chat-completions API at `baseUrl`: a self-hosted open model
 * (Ollama `http://localhost:11434/v1`, vLLM `http://host:8000/v1`, LM Studio, TGI) or a gateway in
 * your own cloud account. Data goes only where `baseUrl` points.
 *
 * Cost: taken from `usage.cost` when the server reports it (LiteLLM does), otherwise null
 * ("not reported"): a self-hosted model has no per-call price, its cost is the hardware.
 */
export class OpenAICompatibleProvider implements LLMProvider {
  readonly name = "openai-compatible";
  private readonly url: string;
  constructor(
    baseUrl: string,
    readonly model: string,
    private apiKey?: string,
    private fetchImpl: typeof fetch = fetch,
    private timeoutMs = 120_000,
    private jsonMode = true,
    readonly guard?: SpendGuard,
  ) {
    this.url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    this.guard?.check();
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const res = await this.fetchImpl(this.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens,
        temperature: 0,
        ...(this.jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`${this.name} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as {
      model?: string;
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new Error(`${this.name}: empty completion`);
    const usd = typeof data.usage?.cost === "number" ? data.usage.cost : null;
    // Only reported cost counts: a self-hosted model has no price, so it is never stopped by the cap.
    if (usd !== null) this.guard?.add(usd);
    return { text, model: data.model ?? this.model, tokensIn: data.usage?.prompt_tokens ?? 0, tokensOut: data.usage?.completion_tokens ?? 0, usd };
  }
}
