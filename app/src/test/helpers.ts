import { createL0 } from "../index.js";
import { ScriptedProvider } from "../llm/scripted.js";
import type { LLMRequest } from "../llm/provider.js";

export const FIXED_NOW = new Date("2026-12-10T12:00:00Z");

/** Fresh L0 wired to the test env with a scripted model and a movable clock. */
export function setup(script: (req: LLMRequest) => string | object | Error) {
  let now = FIXED_NOW.getTime();
  const clock = () => new Date(now);
  const llm = new ScriptedProvider(script);
  const env = createL0({ llm, clock });
  return { ...env, llm, advance: (ms: number) => (now += ms) };
}

export const answer = (text: string, citations: string[], intent = "kb_question") => ({
  intent, answer: text, citations, tool: null, confidence: 0.8,
});
export const tool = (name: string, args: Record<string, unknown>, intent = name) => ({
  intent, answer: null, citations: [], tool: { name, args }, confidence: 0.8,
});
