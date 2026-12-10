/**
 * Runs one case set through its pipeline and scores it (L0 AC-23, L1 AC-19, L2 AC-19). Shared by the
 * single-set run (`pnpm eval --cases …`) and the all-sets report (`pnpm eval`, eval-report AC-1).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { createL0, createSupport } from "../src/index.js";
import { L1_PROMPT_VERSION } from "../src/l1/prompt.js";
import { L2_PROMPT_VERSION } from "../src/l2/prompt.js";
import type { TranscriptTurn } from "../src/contracts/handoff.js";
import { selectProvider } from "../src/llm/select.js";
import { PROMPT_VERSION } from "../src/l0/prompt.js";
import { Baseline, CaseSet, checkGates, pool, ratesOf, scoreCase, summarise, type CaseScore, type Gate, type Metrics, type Rates, type Targets } from "./score.js";

export interface RunOutcome {
  scores: CaseScore[];
  usd: number | null;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  metrics: Metrics;
}

export interface SuiteResult {
  caseSet: string;
  version: number;
  pipeline: z.infer<typeof CaseSet>["pipeline"];
  provider: string;
  model: string;
  promptVersion: string;
  repeat: number;
  /** Cases in the set (one run). */
  cases: number;
  /** Pooled over runs. */
  metrics: Metrics;
  rates: Rates;
  costUsd: number | null;
  costPerRequestUsd: number | null;
  runs: RunOutcome[];
  baseline: Baseline | null;
  /** The baseline was recorded on the same model and prompt version, so it is compared. */
  baselineComparable: boolean;
  baselinePath: string;
  gates: Gate[];
}

export const promptVersionOf = (pipeline: SuiteResult["pipeline"]) =>
  pipeline === "l0+l1+l2"
    ? `${PROMPT_VERSION}+${L1_PROMPT_VERSION}+${L2_PROMPT_VERSION}`
    : pipeline === "l0+l1"
      ? `${PROMPT_VERSION}+${L1_PROMPT_VERSION}`
      : PROMPT_VERSION;

export async function runSuite(
  set: z.infer<typeof CaseSet>,
  opts: { provider?: string; repeat: number; targets: z.input<typeof Targets>; baselinesDir: string; env?: NodeJS.ProcessEnv },
): Promise<SuiteResult> {
  const promptVersion = promptVersionOf(set.pipeline);
  const runs: RunOutcome[] = [];
  let model = "";
  let providerName = "";

  for (let i = 0; i < opts.repeat; i++) {
    const scores: CaseScore[] = [];
    let usd: number | null = 0;
    let tokensIn = 0;
    let tokensOut = 0;
    const t0 = Date.now();
    for (const c of set.cases) {
      const llm = selectProvider(opts.env ?? process.env, opts.provider);
      providerName = llm.name;
      model ||= llm.model;
      // Fresh test environment per case. Each set keeps its pipeline so its baselines stay comparable
      // (L1 AC-20, L2 AC-19): l0 → L0 only, l0+l1 → no L2, l0+l1+l2 → full path.
      const env = set.pipeline === "l0" ? { ...createL0({ llm }), pipeline: null } : createSupport({ llm, l2: set.pipeline === "l0+l1+l2" });
      const history: TranscriptTurn[] = [];
      let result!: Awaited<ReturnType<NonNullable<typeof env.pipeline>["handle"]>>;
      for (const message of [...(c.turns ?? []), c.message]) {
        result = env.pipeline
          ? await env.pipeline.handle({ customerId: c.customerId, message, history: [...history], conversationId: c.id })
          : await env.agent.handle({ customerId: c.customerId, message, history: [...history] });
        const at = new Date().toISOString();
        history.push({ role: "customer", text: message, at }, { role: "assistant", text: result.reply, at });
        if (result.trace.calls[0]?.model) model = result.trace.calls[0].model;
        const t = result.trace.totals; // every turn of a multi-turn case costs money
        usd = usd === null || t.usd === null ? null : usd + t.usd;
        tokensIn += t.tokensIn;
        tokensOut += t.tokensOut;
      }
      scores.push(scoreCase(c, { result, resetRecipients: env.identity.outbox.map((m) => m.to), orderSystemCalls: env.orders.calls }));
    }
    runs.push({ scores, usd, tokensIn, tokensOut, ms: Date.now() - t0, metrics: summarise(scores) });
  }

  const metrics = pool(runs.map((r) => r.metrics));
  const costUsd = runs.some((r) => r.usd === null) ? null : runs.reduce((s, r) => s + (r.usd ?? 0), 0);
  const costPerRequestUsd = costUsd === null ? null : costUsd / (set.cases.length * opts.repeat);
  const baselinePath = join(opts.baselinesDir, `${set.caseSet}.v${set.version}.${providerName}.json`);
  const baseline = existsSync(baselinePath) ? Baseline.parse(JSON.parse(readFileSync(baselinePath, "utf8"))) : null;
  const baselineComparable = !!baseline && baseline.model === model && baseline.promptVersion === promptVersion;
  return {
    caseSet: set.caseSet,
    version: set.version,
    pipeline: set.pipeline,
    provider: providerName,
    model,
    promptVersion,
    repeat: opts.repeat,
    cases: set.cases.length,
    metrics,
    rates: ratesOf(metrics),
    costUsd,
    costPerRequestUsd,
    runs,
    baseline,
    baselineComparable,
    baselinePath,
    gates: checkGates(metrics, costPerRequestUsd, opts.targets, baselineComparable ? baseline : null),
  };
}

export function baselineOf(r: SuiteResult, source: string): Baseline {
  return {
    caseSet: r.caseSet,
    version: r.version,
    provider: r.provider,
    model: r.model,
    promptVersion: r.promptVersion,
    source,
    recordedAt: new Date().toISOString(),
    runs: r.repeat,
    rates: r.rates,
    costPerRequestUsd: r.costPerRequestUsd,
  };
}
