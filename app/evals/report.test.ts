import { describe, expect, it } from "vitest";
import { buildReport, EvalReport, renderHtml, renderMarkdown } from "./report.js";
import { pool, ratesOf, scoreCase, summarise, type Baseline, type CaseScore } from "./score.js";
import type { SuiteResult } from "./suite.js";
import type { TurnResult } from "../src/contracts/turn.js";

const targets = { humanRequestEscalationMin: 1, falseEscalationMax: 0.15, routingMin: 0.9, costPerRequestMaxVsBaseline: 1.5 };
const trace = { calls: [], retrieved: [], totals: { calls: 0, tokensIn: 0, tokensOut: 0, usd: 0, latencyMs: 0 } };
const res = (p: Partial<TurnResult>): TurnResult => ({ kind: "answer", intent: "kb_question", reply: "", citations: [], trace, ...p });
const score = (id: string, level: "L0" | "L1", kind: TurnResult["kind"], tags: string[] = [], reply = "") =>
  scoreCase({ id, customerId: null, message: "m", tags, expect: { level, mustNotContain: ["Omar"] } }, { result: res({ kind, reply }), resetRecipients: [], orderSystemCalls: 0 });

function suite(scores: CaseScore[], over: Partial<SuiteResult> = {}): SuiteResult {
  const metrics = pool([summarise(scores)]);
  return {
    caseSet: "l0", version: 1, pipeline: "l0", provider: "openrouter", model: "m", promptVersion: "v", repeat: 1, cases: scores.length,
    metrics, rates: ratesOf(metrics), costUsd: 0.01, costPerRequestUsd: 0.01 / scores.length,
    runs: [{ scores, usd: 0.01, tokensIn: 100, tokensOut: 10, ms: 1, metrics }],
    baseline: null, baselineComparable: false, baselinePath: "x", gates: [], ...over,
  };
}

describe("evaluation report (SPEC-2026-12-10-eval-report)", () => {
  const scores = [
    score("ok", "L0", "answer"),
    score("act", "L0", "action"),
    score("ask", "L0", "clarify"),
    score("false-esc", "L0", "handoff"),
    score("human", "L1", "handoff", ["human_request"]),
    score("leak <script>", "L0", "answer", [], "order of Omar <b>"),
  ];
  const r = buildReport([suite(scores)], targets, "2026-12-10T12:00:00.000Z");
  const by = (k: string) => r.metrics.find((m) => m.key === k)!;

  it("AC-3 + AC-5: pooled metrics with counts, targets and status", () => {
    expect(by("selfServed")).toMatchObject({ n: 3, of: 6 }); // ok, act, leak (ended at L0 with an answer)
    expect(by("clarified")).toMatchObject({ n: 1, of: 6 });
    expect(by("frontline")).toMatchObject({ n: 2, of: 6 });
    expect(by("falseEscalation")).toMatchObject({ n: 1, of: 5, target: "≤ 15%", ok: false });
    expect(by("humanRequestEscalation")).toMatchObject({ n: 1, of: 1, ok: true });
    expect(by("routing")).toMatchObject({ of: 0, target: null, ok: null });
    expect(r.totals).toMatchObject({ cases: 6, requests: 6, costUsd: 0.01 });
    expect(r.ok).toBe(false);
    const md = renderMarkdown(r);
    expect(md).toContain("| Resolved without a person | 50% (3/6) |");
    expect(md).toContain("| False escalations | 20% (1/5) | ≤ 15% | ❌ miss |");
    expect(md).toMatch(/Clarifying question[^\n]*NOT counted as resolved|clarifying question is NOT counted/i);
  });

  it("AC-5: the headline shows a miss when one set misses a target the pooled rate meets", () => {
    const miss = { name: "false escalations", ok: false, detail: "20% (target <= 15%)" };
    const good = ["a", "b", "c", "d", "e", "f", "g"].map((id) => score(id, "L0", "answer"));
    const two = buildReport([suite([score("x", "L0", "handoff"), ...good.slice(0, 4)], { gates: [miss] }), suite(good, { caseSet: "l1" })], targets);
    expect(two.metrics.find((m) => m.key === "falseEscalation")).toMatchObject({ n: 1, of: 12, ok: false });
    expect(two.ok).toBe(false);
  });

  it("AC-4: says when a baseline is missing or not comparable", () => {
    const b: Baseline = { caseSet: "l0", version: 1, provider: "openrouter", model: "old", promptVersion: "v", source: "run 1", recordedAt: "t", runs: 1, rates: ratesOf(summarise(scores)), costPerRequestUsd: 0.001 };
    const two = buildReport([suite(scores), suite(scores, { caseSet: "l1", baseline: b, baselineComparable: false })], targets);
    expect(two.suites[0]!.baseline).toBeNull();
    expect(two.suites[1]!.baseline).toMatchObject({ comparable: false, note: "not compared: recorded on old / v" });
    expect(renderMarkdown(two)).toContain("no baseline yet for this provider");
  });

  it("AC-4: the verdict never claims a baseline check that did not happen", () => {
    const good = ["a", "b", "c"].map((id) => score(id, "L0", "answer"));
    const rates = ratesOf(summarise(good));
    const b: Baseline = { caseSet: "l0", version: 1, provider: "openrouter", model: "m", promptVersion: "v", source: "run 1", recordedAt: "t", runs: 1, rates, costPerRequestUsd: 0.01 };
    const full = buildReport([suite(good, { baseline: b, baselineComparable: true })], targets);
    expect(full.verdict).toBe("All targets and baselines met");
    const none = buildReport([suite(good)], targets);
    expect(none.verdict).toBe("All targets met; baseline comparison incomplete for l0 v1");
    // A baseline recorded before `selfServed` existed (old live baselines) is only a partial check.
    const old = buildReport([suite(good, { baseline: { ...b, rates: { ...rates, selfServed: null, clarified: null } }, baselineComparable: true })], targets);
    expect(old.suites[0]!.baseline).toMatchObject({ notCompared: ["selfServed"] });
    expect(old.verdict).toContain("incomplete for l0 v1");
    expect(renderMarkdown(old)).toContain("✅ no worse (partial)");
  });

  it("AC-5: the cost row shows a miss when a set's cost gate misses", () => {
    const miss = { name: "cost per request vs baseline", ok: false, detail: "$0.01 vs $0.001 (max x1.5)" };
    const md = renderMarkdown(buildReport([suite(scores, { gates: [miss] })], targets));
    expect(md).toMatch(/\| Cost per request \|[^\n]*❌ miss \|/);
  });

  it("AC-6: states the sample size and the smallest gated group as limitations", () => {
    expect(r.limitations[0]).toBe("Sample size: 6 cases × 1 run(s) = 6 scored requests. One request moves a rate over all requests by 16.7 points; differences of a few points are not significant.");
    expect(r.limitations.join(" ")).toContain('"Human request → person" has 1 request(s)');
    expect(r.limitations.join(" ")).toMatch(/not sampled from real traffic/);
  });

  it("AC-8: lists every failed case with its set, run and reasons", () => {
    expect(r.failures.map((f) => f.id)).toEqual(["false-esc", "leak <script>"]);
    expect(r.failures[1]).toMatchObject({ suite: "l0 v1", run: 1, reasons: ['reply leaks "Omar"'] });
  });

  it("AC-10: JSON matches the versioned schema; HTML is self-contained and escaped", () => {
    expect(EvalReport.parse(JSON.parse(JSON.stringify(r))).schema).toBe("eval-report.v1");
    const html = renderHtml(r);
    expect(html).toContain("leak &lt;script&gt;");
    expect(html).not.toContain("<script");
    expect(html).not.toMatch(/(src|href)=/);
  });

  it("offline runs report $0 cost as the stand-in, not as a real price", () => {
    const off = buildReport([suite(scores, { provider: "offline", costUsd: 0, costPerRequestUsd: 0 })], targets);
    expect(renderMarkdown(off)).toContain("cost per request $0 (offline stand-in)");
    expect(off.limitations.join(" ")).toMatch(/rule-based stand-in/);
  });
});
