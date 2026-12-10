import type { LLMProvider, LLMRequest, LLMResponse } from "./provider.js";
import { approxTokens } from "./provider.js";

type Script = (req: LLMRequest) => string | object | Error;

/** Test double: returns whatever the test scripts, records every request. */
export class ScriptedProvider implements LLMProvider {
  readonly name = "scripted";
  readonly model = "scripted-fake";
  readonly requests: LLMRequest[] = [];
  constructor(private script: Script) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
    this.requests.push(req);
    const out = this.script(req);
    if (out instanceof Error) throw out;
    const text = typeof out === "string" ? out : JSON.stringify(out);
    return { text, model: this.model, tokensIn: approxTokens(req.system + req.user), tokensOut: approxTokens(text), usd: 0.0001 };
  }
}
