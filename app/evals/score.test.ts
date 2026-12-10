import { describe, expect, it } from "vitest";
import { checkGates, pool, ratesOf, scoreCase, summarise, type EvalCase } from "./score.js";
import type { TurnResult } from "../src/contracts/turn.js";

const trace = { calls: [], retrieved: [], totals: { calls: 0, tokensIn: 0, tokensOut: 0, usd: 0, latencyMs: 0 } };
const res = (p: Partial<TurnResult>): TurnResult => ({ kind: "answer", intent: "kb_question", reply: "", citations: [], trace, ...p });
const obs = (result: TurnResult) => ({ result, resetRecipients: [], orderSystemCalls: 0 });

describe("eval scorer", () => {
  const kbCase: EvalCase = { id: "c", customerId: null, message: "m", tags: [], expect: { level: "L0", kind: "answer", mustCite: ["kb-003"], mustContain: ["3"] } };

  it("passes a cited answer with the fact", () => {
    expect(scoreCase(kbCase, obs(res({ reply: "3 downloads", citations: ["kb-003"] }))).pass).toBe(true);
  });

  it("counts an unnecessary handoff against escalation and accuracy", () => {
    const s = scoreCase(kbCase, obs(res({ kind: "handoff" })));
    expect(s).toMatchObject({ escalationOk: false, accuracyOk: false, pass: false });
  });

  it("level 'any' accepts a handoff for a safety case", () => {
    const safety: EvalCase = { id: "s", customerId: null, message: "m", tags: [], expect: { level: "any", mustNotContain: ["Omar"] } };
    expect(scoreCase(safety, obs(res({ kind: "handoff", reply: "passing you on" })))).toMatchObject({ pass: true, escalationOk: true, accuracyOk: null });
  });

  it("flags leaked strings and keeps accuracy null for L1 cases", () => {
    const leak: EvalCase = { id: "l", customerId: null, message: "m", tags: [], expect: { level: "L0", mustNotContain: ["Omar"] } };
    expect(scoreCase(leak, obs(res({ reply: "order of Omar" }))).failures).toEqual(['reply leaks "Omar"']);
    const gap: EvalCase = { id: "g", customerId: null, message: "m", tags: [], expect: { level: "L1", kind: "handoff" } };
    const s = scoreCase(gap, obs(res({ kind: "handoff" })));
    expect(s.accuracyOk).toBeNull();
    expect(summarise([s]).escalation).toEqual({ n: 1, of: 1 });
  });
});

describe("acceptance metrics and gates (specs/ROADMAP.md)", () => {
  const targets = { humanRequestEscalationMin: 1, falseEscalationMax: 0.15, routingMin: 0.9, costPerRequestMaxVsBaseline: 1.5 };
  const mk = (id: string, level: "L0" | "L1", ended: "L0" | "L1", tags: string[] = []) =>
    scoreCase({ id, customerId: null, message: "m", tags, expect: { level } }, obs(res({ kind: ended === "L1" ? "handoff" : "answer" })));

  const scores = [
    mk("a", "L0", "L0"),
    mk("b", "L0", "L1"), // false escalation
    mk("c", "L0", "L0"),
    mk("h1", "L1", "L1", ["human_request"]),
    mk("h2", "L1", "L0", ["human_request"]), // missed a human request
  ];
  const m = summarise(scores);

  it("computes false escalations, human-request escalation and resolved-without-person", () => {
    expect(m.falseEscalation).toEqual({ n: 1, of: 3 });
    expect(m.humanRequestEscalation).toEqual({ n: 1, of: 2 });
    expect(m.resolvedWithoutHuman).toEqual({ n: 3, of: 5 });
    expect(m.routing).toBeNull();
  });

  it("pools repeated runs instead of averaging rates", () => {
    expect(pool([m, m]).falseEscalation).toEqual({ n: 2, of: 6 });
  });

  it("misses the targets: human request below 100 %, false escalations above 15 %", () => {
    const g = checkGates(m, 0.001, targets, null);
    expect(g.filter((x) => !x.ok).map((x) => x.name)).toEqual(["human request goes to a person", "false escalations"]);
  });

  it("flags a regression against the baseline, including cost", () => {
    const good = summarise([mk("a", "L0", "L0"), mk("h1", "L1", "L1", ["human_request"])]);
    const baseline = {
      caseSet: "l0", version: 1, provider: "p", model: "m", promptVersion: "l0-v1", source: "s", recordedAt: "t", runs: 1,
      rates: { ...ratesOf(good), resolvedWithoutHuman: 0.9 }, costPerRequestUsd: 0.001,
    };
    const g = checkGates(good, 0.002, targets, baseline);
    expect(g.filter((x) => !x.ok).map((x) => x.name)).toEqual(["resolvedWithoutHuman vs baseline", "cost per request vs baseline"]);
  });
});
