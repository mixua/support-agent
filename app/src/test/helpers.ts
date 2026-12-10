import { createL0, createSupport } from "../index.js";
import { ScriptedProvider } from "../llm/scripted.js";
import type { LLMRequest } from "../llm/provider.js";
import type { Domain } from "../domain/load.js";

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

type Script = (req: LLMRequest) => string | object | Error;

/** Fresh L0 → L1 pipeline (no L2); `l0` scripts the L0 turn, `l1` the classification call. */
export function setupSupport(l0: Script, l1: Script, domain?: Domain) {
  return wire(l0, l1, null, domain);
}

/** Fresh L0 → L1 → L2 pipeline; `l2` scripts the specialist brief call. */
export function setupFull(l0: Script, l1: Script, l2: Script, domain?: Domain) {
  return wire(l0, l1, l2, domain);
}

function wire(l0: Script, l1: Script, l2: Script | null, domain?: Domain) {
  let now = FIXED_NOW.getTime();
  const clock = () => new Date(now);
  const llm = new ScriptedProvider((req) => (req.context.task === "l1_classify" ? l1(req) : req.context.task === "l2_brief" ? l2!(req) : l0(req)));
  const env = createSupport({ llm, clock, domain, l2: l2 !== null });
  return { ...env, llm, advance: (ms: number) => (now += ms) };
}

export const briefed = (brief = "Two captures and no licence.", hypotheses: { text: string; refs: string[]; likelihood?: string }[] = []) => ({ brief, hypotheses });

export const classified = (category: string, summary = "Customer needs help.", confidence = 0.8) => ({ category, summary, confidence });
export const noAnswer = (intent = "kb_question") => ({ intent, answer: null, citations: [], tool: null, confidence: 0.3 });
