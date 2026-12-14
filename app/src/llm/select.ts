import type { LLMProvider } from "./provider.js";
import { OfflineProvider } from "./offline.js";
import { OpenRouterProvider, DEFAULT_OPENROUTER_MODEL, SpendGuard } from "./openrouter.js";

/** Cap per process when LLM_BUDGET_USD is not set: ~2,800 requests on the default model. */
export const DEFAULT_LLM_BUDGET_USD = 1;

/** One guard per limit for the whole process, so the cap covers every call of a run. */
const guards = new Map<number, SpendGuard>();
function guardFor(env: NodeJS.ProcessEnv): SpendGuard {
  const raw = env.LLM_BUDGET_USD;
  const limit = raw === undefined || raw === "" ? DEFAULT_LLM_BUDGET_USD : Number(raw);
  if (!Number.isFinite(limit) || limit <= 0) throw new Error(`LLM_BUDGET_USD must be a positive number, got "${raw}"`);
  let g = guards.get(limit);
  if (!g) guards.set(limit, (g = new SpendGuard(limit)));
  return g;
}

/**
 * Picks the provider from config. `LLM_PROVIDER=offline|openrouter`; without the setting,
 * OpenRouter is used when `OPENROUTER_API_KEY` is set, otherwise the offline stand-in (AC-21).
 * `LLM_MODEL` overrides the model; `LLM_BUDGET_USD` caps what this process may spend on OpenRouter
 * (default `DEFAULT_LLM_BUDGET_USD`, $1).
 */
export function selectProvider(env: NodeJS.ProcessEnv = process.env, override?: string): LLMProvider {
  const wanted = override ?? env.LLM_PROVIDER ?? (env.OPENROUTER_API_KEY ? "openrouter" : "offline");
  if (wanted === "offline") return new OfflineProvider();
  if (wanted === "openrouter") {
    if (!env.OPENROUTER_API_KEY) throw new Error("LLM_PROVIDER=openrouter needs OPENROUTER_API_KEY");
    return new OpenRouterProvider(env.OPENROUTER_API_KEY, env.LLM_MODEL || DEFAULT_OPENROUTER_MODEL, fetch, 30_000, guardFor(env));
  }
  throw new Error(`Unknown LLM_PROVIDER: ${wanted}`);
}
