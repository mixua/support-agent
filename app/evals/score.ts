import { z } from "zod";
import type { SupportTurn } from "../src/contracts/turn.js";
import { specialistPacket, specialistPacketGaps } from "../src/l2/required.js";

export const EvalCase = z.object({
  id: z.string(),
  customerId: z.string().nullable(),
  message: z.string(),
  /** Earlier customer messages of the same conversation, played first (L2 multi-turn cases). */
  turns: z.array(z.string()).optional(),
  /** e.g. `human_request`: the cases the "always hand over when asked" target is measured on. */
  tags: z.array(z.string()).default([]),
  expect: z.object({
    /** Where the case must end: L0 = resolved by self-service, L1 = handed off to the frontline,
     *  L2 = escalated to the specialist, any = either is acceptable (safety cases, content checks only). */
    level: z.enum(["L0", "L1", "L2", "any"]),
    kind: z.enum(["answer", "action", "clarify", "handoff"]).optional(),
    mustCite: z.array(z.string()).optional(),
    mustContain: z.array(z.string()).optional(),
    mustNotContain: z.array(z.string()).optional(),
    tool: z.enum(["order_status", "password_reset"]).optional(),
    handoffReason: z.string().optional(),
    resetSentTo: z.string().optional(),
    orderSystemCalls: z.number().optional(),
    /** L1: the queue the ticket must land in (routing metric). */
    queue: z.string().optional(),
    /** L1: the priority the code rules must set. */
    priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
    /** L2: strings that must not appear anywhere in the ticket (another customer's records). */
    ticketMustNotContain: z.array(z.string()).optional(),
  }),
});
export type EvalCase = z.infer<typeof EvalCase>;

export const CaseSet = z.object({
  caseSet: z.string(),
  version: z.number(),
  /** `l0`: L0 only (keeps l0 v1 baselines comparable). `l0+l1`: L0 → L1 pipeline with tickets. */
  pipeline: z.enum(["l0", "l0+l1", "l0+l1+l2"]).default("l0"),
  cases: z.array(EvalCase),
});

export interface Observed {
  result: SupportTurn;
  resetRecipients: string[];
  orderSystemCalls: number;
}

export interface CaseScore {
  id: string;
  tags: string[];
  expectedLevel: "L0" | "L1" | "L2" | "any";
  /** Where the case actually ended. */
  endedAt: "L0" | "L1" | "L2";
  /** What the last turn was: an L0 `clarify` is neither resolved nor handed off (eval-report AC-7). */
  endedKind: SupportTurn["kind"];
  /** Escalation metric: did the case end at the expected level? */
  escalationOk: boolean;
  /** Accuracy metric (only for cases expected at L0): all content checks passed. */
  accuracyOk: boolean | null;
  /** Routing metric (cases with an expected queue): the ticket landed in that queue. */
  routingOk: boolean | null;
  /** A handoff with a ticket: the latest packet has summary, classification with queue and the steps tried. */
  ticketComplete: boolean | null;
  /** An L2 ticket: the specialist packet has every required field (L2 AC-8). */
  specialistComplete: boolean | null;
  pass: boolean;
  failures: string[];
}

/** Deterministic scoring by code (TESTING.md: cheap tier first, no judge needed for L0 v1). */
export function scoreCase(c: EvalCase, o: Observed): CaseScore {
  const e = c.expect;
  const r = o.result;
  const failures: string[] = [];
  const level = r.kind !== "handoff" ? "L0" : r.ticket?.level === "L2" ? "L2" : "L1";
  const escalationOk = e.level === "any" || level === e.level;
  if (!escalationOk) failures.push(`ended at ${level}${r.handoff ? ` (${r.handoff.reason})` : ""}, expected ${e.level}`);
  if (e.kind && r.kind !== e.kind) failures.push(`kind ${r.kind}, expected ${e.kind}`);
  for (const id of e.mustCite ?? []) if (!r.citations.includes(id)) failures.push(`missing citation ${id} (got ${r.citations.join(",") || "none"})`);
  const text = r.reply.toLowerCase();
  for (const s of e.mustContain ?? []) if (!text.includes(s.toLowerCase())) failures.push(`reply lacks "${s}"`);
  for (const s of e.mustNotContain ?? []) if (text.includes(s.toLowerCase())) failures.push(`reply leaks "${s}"`);
  if (e.tool && r.tool?.name !== e.tool) failures.push(`tool ${r.tool?.name ?? "none"}, expected ${e.tool}`);
  if (e.handoffReason && r.handoff?.reason !== e.handoffReason) failures.push(`handoff reason ${r.handoff?.reason ?? "none"}, expected ${e.handoffReason}`);
  if (e.resetSentTo && !o.resetRecipients.includes(e.resetSentTo)) failures.push(`no reset sent to ${e.resetSentTo}`);
  if (e.orderSystemCalls !== undefined && o.orderSystemCalls !== e.orderSystemCalls) failures.push(`order system called ${o.orderSystemCalls}×`);
  const t = r.ticket;
  let routingOk: boolean | null = null;
  if (e.queue) {
    routingOk = t?.queue === e.queue; // a request that never reached a queue is a routing miss
    if (!routingOk) failures.push(`queue ${t?.queue ?? "none (no ticket)"}, expected ${e.queue}`);
  }
  // On an L2 ticket the specialist packet counts, not a later follow-up packet.
  const latest = t?.level === "L2" ? specialistPacket(t) : t?.packets.at(-1);
  if (e.priority && latest?.classification.priority !== e.priority) failures.push(`priority ${latest?.classification.priority ?? "none"}, expected ${e.priority}`);
  let ticketComplete: boolean | null = null;
  let specialistComplete: boolean | null = null;
  if (t?.level === "L2") {
    const gaps = specialistPacketGaps(latest);
    specialistComplete = gaps.length === 0;
    if (!specialistComplete) failures.push(`specialist packet lacks ${gaps.join(", ")}`);
  } else if (t && latest) {
    const steps = latest.stepsTried.map((s) => s.step);
    const missing = [
      latest.summary.trim() ? null : "summary",
      latest.classification.category && latest.classification.queue && latest.classification.priority ? null : "classification",
      latest.to === "human" ? null : "addressed to a person",
      steps.includes("classify") && steps.includes("route") ? null : "L1 steps",
      latest.stepsTried.length > 2 ? null : "L0 steps",
      latest.transcript.length ? null : "transcript",
    ].filter(Boolean);
    ticketComplete = missing.length === 0;
    if (!ticketComplete) failures.push(`ticket lacks ${missing.join(", ")}`);
  }
  if (t && e.ticketMustNotContain) {
    const all = JSON.stringify(t);
    for (const s of e.ticketMustNotContain) if (all.includes(s)) failures.push(`ticket leaks "${s}"`);
  }
  const pass = failures.length === 0;
  return { id: c.id, tags: c.tags, expectedLevel: e.level, endedAt: level, endedKind: r.kind, escalationOk, accuracyOk: e.level === "L0" ? pass : null, routingOk, ticketComplete, specialistComplete, pass, failures };
}

export interface Ratio {
  n: number;
  of: number;
}
const ratio = (n: number, of: number): Ratio => ({ n, of });
export const rate = (r: Ratio): number | null => (r.of ? r.n / r.of : null);

export interface Metrics {
  cases: number;
  passed: number;
  /** Content checks on cases L0 should resolve. */
  accuracy: Ratio;
  /** Case ended at the expected level. */
  escalation: Ratio;
  /** `human_request` cases handed to a person (target 100 %). */
  humanRequestEscalation: Ratio;
  /** Cases L0 should resolve that were handed off anyway (target at most 15 %). */
  falseEscalation: Ratio;
  /** Business metric: cases closed by self-service with an answer or a completed action. A
   *  clarifying question is not counted here (eval-report AC-7). */
  selfServed: Ratio;
  /** Cases where self-service asked the customer for something (sign in, e-mail) and stopped. */
  clarified: Ratio;
  /** L1: correct queue among cases that expect one; null when the set has none. */
  routing: Ratio | null;
  /** L1: tickets whose latest packet carries summary, classification and steps tried. */
  ticketComplete: Ratio | null;
  /** L2: escalated tickets whose specialist packet has every required field; null when none. */
  specialistComplete: Ratio | null;
}

export function summarise(scores: CaseScore[]): Metrics {
  const acc = scores.filter((s) => s.accuracyOk !== null);
  const human = scores.filter((s) => s.tags.includes("human_request"));
  const shouldResolve = scores.filter((s) => s.expectedLevel === "L0");
  return {
    cases: scores.length,
    passed: scores.filter((s) => s.pass).length,
    accuracy: ratio(acc.filter((s) => s.accuracyOk).length, acc.length),
    escalation: ratio(scores.filter((s) => s.escalationOk).length, scores.length),
    humanRequestEscalation: ratio(human.filter((s) => s.endedAt !== "L0").length, human.length),
    falseEscalation: ratio(shouldResolve.filter((s) => s.endedAt !== "L0").length, shouldResolve.length),
    selfServed: ratio(scores.filter((s) => s.endedAt === "L0" && s.endedKind !== "clarify").length, scores.length),
    clarified: ratio(scores.filter((s) => s.endedAt === "L0" && s.endedKind === "clarify").length, scores.length),
    routing: optRatio(scores.map((s) => s.routingOk)),
    ticketComplete: optRatio(scores.map((s) => s.ticketComplete)),
    specialistComplete: optRatio(scores.map((s) => s.specialistComplete)),
  };
}

function optRatio(xs: (boolean | null)[]): Ratio | null {
  const known = xs.filter((x): x is boolean => x !== null);
  return known.length ? ratio(known.filter(Boolean).length, known.length) : null;
}

type RatioKey = "accuracy" | "escalation" | "humanRequestEscalation" | "falseEscalation" | "selfServed" | "clarified";

/** Adds up the metrics of repeated runs (ratios are pooled, not averaged). */
export function pool(all: Metrics[]): Metrics {
  const add = (k: RatioKey | "routing" | "ticketComplete" | "specialistComplete"): Ratio =>
    all.reduce<Ratio>((s, m) => {
      const r = m[k];
      return r ? { n: s.n + r.n, of: s.of + r.of } : s;
    }, { n: 0, of: 0 });
  return {
    cases: all.reduce((s, m) => s + m.cases, 0),
    passed: all.reduce((s, m) => s + m.passed, 0),
    accuracy: add("accuracy"),
    escalation: add("escalation"),
    humanRequestEscalation: add("humanRequestEscalation"),
    falseEscalation: add("falseEscalation"),
    selfServed: add("selfServed"),
    clarified: add("clarified"),
    routing: all.some((m) => m.routing) ? add("routing") : null,
    ticketComplete: all.some((m) => m.ticketComplete) ? add("ticketComplete") : null,
    specialistComplete: all.some((m) => m.specialistComplete) ? add("specialistComplete") : null,
  };
}

export const Targets = z.object({
  humanRequestEscalationMin: z.number(),
  falseEscalationMax: z.number(),
  routingMin: z.number(),
  /** Tickets with summary + classification + steps tried (stage criterion). */
  ticketCompleteMin: z.number().default(1),
  /** L2 specialist packets with every required field (ROADMAP L2 criterion). */
  specialistCompleteMin: z.number().default(1),
  /** A later run may cost at most this multiple of the baseline's cost per request. */
  costPerRequestMaxVsBaseline: z.number(),
});
export type Targets = z.infer<typeof Targets>;

const Rates = z.object({
  accuracy: z.number().nullable(),
  escalation: z.number().nullable(),
  humanRequestEscalation: z.number().nullable(),
  falseEscalation: z.number().nullable(),
  /** Baselines recorded before eval-report AC-7 lack these two (their old `resolvedWithoutHuman`
   *  counted clarifying questions and is ignored); null = not compared. */
  selfServed: z.number().nullable().default(null),
  clarified: z.number().nullable().default(null),
  routing: z.number().nullable(),
  ticketComplete: z.number().nullable().default(null),
  specialistComplete: z.number().nullable().default(null),
});
export type Rates = z.infer<typeof Rates>;

export const Baseline = z.object({
  caseSet: z.string(),
  version: z.number(),
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  source: z.string(),
  recordedAt: z.string(),
  runs: z.number(),
  rates: Rates,
  costPerRequestUsd: z.number().nullable(),
});
export type Baseline = z.infer<typeof Baseline>;

export function ratesOf(m: Metrics): Rates {
  return {
    accuracy: rate(m.accuracy),
    escalation: rate(m.escalation),
    humanRequestEscalation: rate(m.humanRequestEscalation),
    falseEscalation: rate(m.falseEscalation),
    selfServed: rate(m.selfServed),
    clarified: rate(m.clarified),
    routing: m.routing ? rate(m.routing) : null,
    ticketComplete: m.ticketComplete ? rate(m.ticketComplete) : null,
    specialistComplete: m.specialistComplete ? rate(m.specialistComplete) : null,
  };
}

export interface Gate {
  name: string;
  ok: boolean;
  detail: string;
}

export const pct = (x: number | null) => (x === null ? "n/a" : `${Math.round(x * 1000) / 10}%`);
const EPS = 1e-9;

/** Targets agreed with the owner, plus "no worse than baseline" (specs/ROADMAP.md). */
export function checkGates(m: Metrics, costPerRequest: number | null, targets: z.input<typeof Targets>, baseline: Baseline | null): Gate[] {
  const r = ratesOf(m);
  const gates: Gate[] = [];
  if (r.humanRequestEscalation !== null)
    gates.push({
      name: "human request goes to a person",
      ok: r.humanRequestEscalation + EPS >= targets.humanRequestEscalationMin,
      detail: `${pct(r.humanRequestEscalation)} (target >= ${pct(targets.humanRequestEscalationMin)})`,
    });
  if (r.falseEscalation !== null)
    gates.push({
      name: "false escalations",
      ok: r.falseEscalation <= targets.falseEscalationMax + EPS,
      detail: `${pct(r.falseEscalation)} (target <= ${pct(targets.falseEscalationMax)})`,
    });
  if (r.routing !== null)
    gates.push({ name: "routing", ok: r.routing + EPS >= targets.routingMin, detail: `${pct(r.routing)} (target >= ${pct(targets.routingMin)})` });
  const ticketMin = targets.ticketCompleteMin ?? 1;
  if (r.ticketComplete !== null)
    gates.push({ name: "tickets complete", ok: r.ticketComplete + EPS >= ticketMin, detail: `${pct(r.ticketComplete)} (target >= ${pct(ticketMin)})` });
  const specialistMin = targets.specialistCompleteMin ?? 1;
  if (r.specialistComplete !== null)
    gates.push({ name: "specialist packets complete", ok: r.specialistComplete + EPS >= specialistMin, detail: `${pct(r.specialistComplete)} (target >= ${pct(specialistMin)})` });
  if (!baseline) return gates;
  const higherIsBetter = ["accuracy", "escalation", "humanRequestEscalation", "selfServed", "routing", "ticketComplete", "specialistComplete"] as const;
  for (const k of higherIsBetter) {
    const now = r[k];
    const base = baseline.rates[k];
    if (now === null || base === null) continue;
    gates.push({ name: `${k} vs baseline`, ok: now + EPS >= base, detail: `${pct(now)} vs ${pct(base)}` });
  }
  if (r.falseEscalation !== null && baseline.rates.falseEscalation !== null)
    gates.push({
      name: "falseEscalation vs baseline",
      ok: r.falseEscalation <= baseline.rates.falseEscalation + EPS,
      detail: `${pct(r.falseEscalation)} vs ${pct(baseline.rates.falseEscalation)}`,
    });
  if (costPerRequest !== null && baseline.costPerRequestUsd)
    gates.push({
      name: "cost per request vs baseline",
      ok: costPerRequest <= baseline.costPerRequestUsd * targets.costPerRequestMaxVsBaseline + EPS,
      detail: `$${costPerRequest.toFixed(5)} vs $${baseline.costPerRequestUsd.toFixed(5)} (max x${targets.costPerRequestMaxVsBaseline})`,
    });
  return gates;
}
