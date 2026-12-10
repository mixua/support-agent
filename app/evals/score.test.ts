import { describe, expect, it } from "vitest";
import { Baseline, checkGates, pool, ratesOf, scoreCase, summarise, type EvalCase } from "./score.js";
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
  const targets = { ticketCompleteMin: 1, humanRequestEscalationMin: 1, falseEscalationMax: 0.15, routingMin: 0.9, costPerRequestMaxVsBaseline: 1.5 };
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
    expect(m.selfServed).toEqual({ n: 3, of: 5 });
    expect(m.clarified).toEqual({ n: 0, of: 5 });
    expect(m.routing).toBeNull();
    expect(m.ticketComplete).toBeNull();
  });

  it("AC-7: a clarifying question is neither resolved nor handed off", () => {
    const ask = scoreCase({ id: "q", customerId: null, message: "m", tags: [], expect: { level: "L0", kind: "clarify" } }, obs(res({ kind: "clarify" })));
    const done = scoreCase({ id: "a", customerId: null, message: "m", tags: [], expect: { level: "L0" } }, obs(res({ kind: "action" })));
    const m2 = summarise([ask, done]);
    expect(ask).toMatchObject({ endedAt: "L0", endedKind: "clarify", pass: true });
    expect(m2.selfServed).toEqual({ n: 1, of: 2 });
    expect(m2.clarified).toEqual({ n: 1, of: 2 });
    expect(m2.falseEscalation).toEqual({ n: 0, of: 2 });
  });

  it("AC-7: baselines recorded before the split ignore the old metric", () => {
    const old = Baseline.parse({
      caseSet: "l0", version: 1, provider: "p", model: "m", promptVersion: "v", source: "s", recordedAt: "t", runs: 1, costPerRequestUsd: 0,
      rates: { accuracy: 1, escalation: 1, humanRequestEscalation: 1, falseEscalation: 0, resolvedWithoutHuman: 0.9, routing: null },
    });
    expect(old.rates).toMatchObject({ selfServed: null, clarified: null });
    expect(checkGates(summarise([mk("a", "L0", "L1")]), 0, targets, old).map((g) => g.name)).not.toContain("selfServed vs baseline");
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
      rates: { ...ratesOf(good), selfServed: 0.9 }, costPerRequestUsd: 0.001,
    };
    const g = checkGates(good, 0.002, targets, baseline);
    expect(g.filter((x) => !x.ok).map((x) => x.name)).toEqual(["selfServed vs baseline", "cost per request vs baseline"]);
  });
});

describe("L1 routing and ticket scoring (L1 AC-19)", () => {
  const routeCase: EvalCase = { id: "r", customerId: null, message: "m", tags: [], expect: { level: "L1", kind: "handoff", queue: "billing", priority: "high" } };
  const step = (s: string) => ({ step: s, detail: "", outcome: "ok", refs: [] });
  const packet = (over: object = {}) => ({
    schemaVersion: 1, id: "HO-1", createdAt: "t", from: "L1", to: "human", reason: "customer_requested",
    customer: { id: null, signedIn: false, emailMasked: null, name: null },
    classification: { intent: "human_request", confidence: 1, category: "billing", priority: "high", queue: "billing" },
    summary: "s", transcript: [{ role: "customer", text: "m", at: "t" }],
    stepsTried: [step("precheck"), step("classify"), step("route")], evidence: [], openQuestions: [],
    aiCost: { calls: 1, tokensIn: 1, tokensOut: 1, usd: 0 }, ...over,
  });
  const ticket = (queue: string, p = packet()) => ({ id: "T-1", status: "open", level: "L1", queue, packets: [p], events: [] }) as any;

  it("scores the right queue and a complete ticket", () => {
    const s = scoreCase(routeCase, obs({ ...res({ kind: "handoff" }), ticket: ticket("billing") } as any));
    expect(s).toMatchObject({ pass: true, routingOk: true, ticketComplete: true });
  });

  it("a wrong queue, a missing ticket or a wrong priority is a miss", () => {
    expect(scoreCase(routeCase, obs({ ...res({ kind: "handoff" }), ticket: ticket("general") } as any)).routingOk).toBe(false);
    const resolved = scoreCase(routeCase, obs(res({ kind: "answer" })));
    expect(resolved).toMatchObject({ routingOk: false, ticketComplete: null });
    const low = packet({ classification: { intent: "human_request", confidence: 1, category: "billing", priority: "normal", queue: "billing" } });
    expect(scoreCase(routeCase, obs({ ...res({ kind: "handoff" }), ticket: ticket("billing", low) } as any)).failures).toContain("priority normal, expected high");
  });

  it("a ticket without the L1 steps or summary is incomplete, and the gate flags it", () => {
    const bad = packet({ stepsTried: [step("precheck")] });
    const s = scoreCase(routeCase, obs({ ...res({ kind: "handoff" }), ticket: ticket("billing", bad) } as any));
    expect(s.ticketComplete).toBe(false);
    const m = summarise([s]);
    expect(m.routing).toEqual({ n: 1, of: 1 });
    expect(m.ticketComplete).toEqual({ n: 0, of: 1 });
    const g = checkGates(m, 0, { humanRequestEscalationMin: 1, falseEscalationMax: 0.15, routingMin: 0.9, costPerRequestMaxVsBaseline: 1.5 }, null);
    expect(g.find((x) => x.name === "tickets complete")?.ok).toBe(false);
  });

  it("routing below 90 % misses the target", () => {
    const ok = scoreCase(routeCase, obs({ ...res({ kind: "handoff" }), ticket: ticket("billing") } as any));
    const miss = scoreCase(routeCase, obs({ ...res({ kind: "handoff" }), ticket: ticket("general") } as any));
    const g = checkGates(summarise([ok, ok, ok, ok, ok, ok, ok, ok, miss, miss]), 0, { humanRequestEscalationMin: 1, falseEscalationMax: 0.15, routingMin: 0.9, costPerRequestMaxVsBaseline: 1.5 }, null);
    expect(g.find((x) => x.name === "routing")).toMatchObject({ ok: false, detail: "80% (target >= 90%)" });
  });
});

describe("L2 scoring (L2 AC-19)", () => {
  const l2Case: EvalCase = { id: "l2", customerId: "cust-004", message: "m", tags: ["human_request"], expect: { level: "L2", queue: "l2-commerce", ticketMustNotContain: ["SECRET"] } };
  const l1Case: EvalCase = { id: "c", customerId: "cust-001", message: "m", tags: ["human_request"], expect: { level: "L1", queue: "billing" } };
  const step = (s: string) => ({ step: s, detail: "", outcome: "ok", refs: [] });
  const ev = [{ kind: "system_record", ref: "ORD-1", excerpt: "order" }];
  const l2packet = (over: object = {}) => ({
    schemaVersion: 1, id: "HO-2", createdAt: "t", from: "L1", to: "L2", reason: "complex_issue",
    customer: { id: "cust-004", signedIn: true, emailMasked: null, name: "P" },
    classification: { intent: "human_request", confidence: 1, category: "billing", priority: "high", queue: "l2-commerce" },
    summary: "s", transcript: [{ role: "customer", text: "m", at: "t" }],
    stepsTried: ["precheck", "classify", "route", "investigate", "escalate"].map(step), evidence: ev, openQuestions: ["Payments: why?"],
    aiCost: { calls: 2, tokensIn: 1, tokensOut: 1, usd: 0 },
    investigation: {
      scope: { ordersChecked: ["ORD-1"], systems: [] },
      findings: [{ kind: "duplicate_charge", title: "t", refs: ["ORD-1"] }],
      timeline: [{ at: "2026-12-09", event: "a", ref: "ORD-1" }, { at: "2026-12-10", event: "b", ref: null }],
      ruledOut: [{ cause: "c", why: "w", refs: ["ORD-1"] }],
      hypotheses: [{ text: "h", refs: ["ORD-1"], likelihood: "high", by: "rules" }],
      nextSteps: [{ text: "Refund", refs: ["ORD-1"] }],
      brief: null,
    },
    ...over,
  });
  const l2ticket = (p: object) => ({ id: "T-2", status: "open", level: "L2", queue: "l2-commerce", packets: [p], events: [] }) as any;

  it("an escalated ticket with a complete packet passes and counts as a person", () => {
    const s = scoreCase(l2Case, obs({ ...res({ kind: "handoff" }), ticket: l2ticket(l2packet()) } as any));
    expect(s).toMatchObject({ pass: true, endedAt: "L2", specialistComplete: true, ticketComplete: null, routingOk: true });
    const m = summarise([s]);
    expect(m.humanRequestEscalation).toEqual({ n: 1, of: 1 });
    expect(m.specialistComplete).toEqual({ n: 1, of: 1 });
  });

  it("an incomplete specialist packet, a leak or an escalation that should not happen are misses", () => {
    const thin = l2packet({ investigation: { ...l2packet().investigation, ruledOut: [], nextSteps: [] }, summary: "SECRET" });
    const s = scoreCase(l2Case, obs({ ...res({ kind: "handoff" }), ticket: l2ticket(thin) } as any));
    expect(s.specialistComplete).toBe(false);
    expect(s.failures.join(" ")).toMatch(/ruled-out causes, next steps/);
    expect(s.failures).toContain('ticket leaks "SECRET"');
    const wrong = scoreCase(l1Case, obs({ ...res({ kind: "handoff" }), ticket: l2ticket(l2packet()) } as any));
    expect(wrong).toMatchObject({ escalationOk: false, routingOk: false, endedAt: "L2" });
    const g = checkGates(summarise([s]), 0, { humanRequestEscalationMin: 1, falseEscalationMax: 0.15, routingMin: 0.9, costPerRequestMaxVsBaseline: 1.5 }, null);
    expect(g.find((x) => x.name === "specialist packets complete")?.ok).toBe(false);
  });
});
