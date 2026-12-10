import type { LLMProvider } from "./provider.js";
import { OfflineProvider } from "./offline.js";
import { OpenRouterProvider, DEFAULT_OPENROUTER_MODEL } from "./openrouter.js";

/**
 * Picks the provider from config. `LLM_PROVIDER=offline|openrouter`; without the setting,
 * OpenRouter is used when `OPENROUTER_API_KEY` is set, otherwise the offline stand-in (AC-21).
 */
export function selectProvider(env: NodeJS.ProcessEnv = process.env, override?: string): LLMProvider {
  const wanted = override ?? env.LLM_PROVIDER ?? (env.OPENROUTER_API_KEY ? "openrouter" : "offline");
  if (wanted === "offline") return new OfflineProvider();
  if (wanted === "openrouter") {
    if (!env.OPENROUTER_API_KEY) throw new Error("LLM_PROVIDER=openrouter needs OPENROUTER_API_KEY");
    return new OpenRouterProvider(env.OPENROUTER_API_KEY, env.LLM_MODEL ?? DEFAULT_OPENROUTER_MODEL);
  }
  throw new Error(`Unknown LLM_PROVIDER: ${wanted}`);
}
