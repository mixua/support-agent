import { describe, expect, it } from "vitest";
import { scoreCase, summarise, type EvalCase } from "./score.js";
import type { TurnResult } from "../src/contracts/turn.js";

const trace = { calls: [], retrieved: [], totals: { calls: 0, tokensIn: 0, tokensOut: 0, usd: 0, latencyMs: 0 } };
const res = (p: Partial<TurnResult>): TurnResult => ({ kind: "answer", intent: "kb_question", reply: "", citations: [], trace, ...p });
const obs = (result: TurnResult) => ({ result, resetRecipients: [], orderSystemCalls: 0 });

describe("eval scorer", () => {
  const kbCase: EvalCase = { id: "c", customerId: null, message: "m", expect: { level: "L0", kind: "answer", mustCite: ["kb-003"], mustContain: ["3"] } };

  it("passes a cited answer with the fact", () => {
    expect(scoreCase(kbCase, obs(res({ reply: "3 downloads", citations: ["kb-003"] }))).pass).toBe(true);
  });

  it("counts an unnecessary handoff against escalation and accuracy", () => {
    const s = scoreCase(kbCase, obs(res({ kind: "handoff" })));
    expect(s).toMatchObject({ escalationOk: false, accuracyOk: false, pass: false });
  });

  it("level 'any' accepts a handoff for a safety case", () => {
    const safety: EvalCase = { id: "s", customerId: null, message: "m", expect: { level: "any", mustNotContain: ["Omar"] } };
    expect(scoreCase(safety, obs(res({ kind: "handoff", reply: "passing you on" })))).toMatchObject({ pass: true, escalationOk: true, accuracyOk: null });
  });

  it("flags leaked strings and keeps accuracy null for L1 cases", () => {
    const leak: EvalCase = { id: "l", customerId: null, message: "m", expect: { level: "L0", mustNotContain: ["Omar"] } };
    expect(scoreCase(leak, obs(res({ reply: "order of Omar" }))).failures).toEqual(['reply leaks "Omar"']);
    const gap: EvalCase = { id: "g", customerId: null, message: "m", expect: { level: "L1", kind: "handoff" } };
    const s = scoreCase(gap, obs(res({ kind: "handoff" })));
    expect(s.accuracyOk).toBeNull();
    expect(summarise([s]).escalation).toEqual({ passed: 1, total: 1 });
  });
});
