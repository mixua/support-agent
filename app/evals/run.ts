/**
 * Eval runner (L0 AC-23, L1 AC-19; acceptance criteria in specs/ROADMAP.md). Usage:
 *   pnpm eval                                   # l0 v1 set, offline stand-in model (no key)
 *   pnpm eval --cases evals/cases/l1.v1.json    # l1 v1 set: L0 → L1 pipeline, routing + tickets
 *   pnpm eval --cases evals/cases/l2.v1.json    # l2 v1 set: L0 → L1 → L2, specialist packets
 *   pnpm eval --provider openrouter --repeat 2  # real model, needs OPENROUTER_API_KEY
 *   pnpm eval --gate                            # exit 1 if a target or the baseline is missed
 *   pnpm eval --require-all                     # exit 1 unless every case passes (offline CI)
 *   pnpm eval --write-baseline                  # record this run as the baseline (commit it)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createL0, createSupport } from "../src/index.js";
import { L1_PROMPT_VERSION } from "../src/l1/prompt.js";
import { L2_PROMPT_VERSION } from "../src/l2/prompt.js";
import type { TranscriptTurn } from "../src/contracts/handoff.js";
import { selectProvider } from "../src/llm/select.js";
import { PROMPT_VERSION } from "../src/l0/prompt.js";
import {
  Baseline,
  CaseSet,
  checkGates,
  pct,
  pool,
  rate,
  ratesOf,
  scoreCase,
  summarise,
  Targets,
  type CaseScore,
  type Ratio,
} from "./score.js";

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    provider: { type: "string" },
    cases: { type: "string", default: join(here, "cases/l0.v1.json") },
    repeat: { type: "string", default: "1" },
    gate: { type: "boolean", default: false },
    "require-all": { type: "boolean", default: false },
    "write-baseline": { type: "boolean", default: false },
    quiet: { type: "boolean", default: false },
  },
});

const set = CaseSet.parse(JSON.parse(readFileSync(values.cases!, "utf8")));
const targets = Targets.parse(JSON.parse(readFileSync(join(here, "targets.json"), "utf8")));
const repeat = Math.max(1, Number(values.repeat));
const promptVersion =
  set.pipeline === "l0+l1+l2"
    ? `${PROMPT_VERSION}+${L1_PROMPT_VERSION}+${L2_PROMPT_VERSION}`
    : set.pipeline === "l0+l1"
      ? `${PROMPT_VERSION}+${L1_PROMPT_VERSION}`
      : PROMPT_VERSION;
const runs: { scores: CaseScore[]; usd: number | null; tokensIn: number; tokensOut: number; ms: number }[] = [];
let model = "";
let providerName = "";

for (let i = 0; i < repeat; i++) {
  const scores: CaseScore[] = [];
  let usd: number | null = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  const t0 = Date.now();
  for (const c of set.cases) {
    const llm = selectProvider(process.env, values.provider);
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
  runs.push({ scores, usd, tokensIn, tokensOut, ms: Date.now() - t0 });
}

const perRun = runs.map((r) => summarise(r.scores));
const m = pool(perRun);
const requests = set.cases.length * repeat;
const totalUsd = runs.some((r) => r.usd === null) ? null : runs.reduce((s, r) => s + (r.usd ?? 0), 0);
const costPerRequest = totalUsd === null ? null : totalUsd / requests;

const baselinePath = join(here, "baselines", `${set.caseSet}.v${set.version}.${providerName}.json`);
const baseline = existsSync(baselinePath) ? Baseline.parse(JSON.parse(readFileSync(baselinePath, "utf8"))) : null;
const comparable = baseline && baseline.model === model && baseline.promptVersion === promptVersion ? baseline : null;
const gates = checkGates(m, costPerRequest, targets, comparable);

const line = (label: string, r: Ratio | null) =>
  console.log(`${label.padEnd(34)} ${r ? `${r.n}/${r.of}`.padEnd(8) + pct(rate(r)) : "n/a (no cases for this metric)"}`);

if (!values.quiet) {
  console.log(`\nCase set ${set.caseSet} v${set.version} (${set.pipeline}) · provider ${providerName} · model ${model} · prompt ${promptVersion} · runs ${repeat}\n`);
  for (const s of runs.at(-1)!.scores) console.log(`${s.pass ? "PASS" : "FAIL"}  ${s.id}${s.failures.length ? "  — " + s.failures.join("; ") : ""}`);
  console.log("");
}
line("Answer accuracy (L0 cases)", m.accuracy);
line("Escalation (ended at right level)", m.escalation);
line("Routing (right queue)", m.routing);
line("Tickets complete", m.ticketComplete);
line("Specialist packets complete (L2)", m.specialistComplete);
line("Human request → person", m.humanRequestEscalation);
line("False escalations", m.falseEscalation);
line("Resolved without a person", m.resolvedWithoutHuman);
line("All checks", { n: m.passed, of: m.cases });
console.log(
  `Cost per request                   ${costPerRequest === null ? "not reported" : "$" + costPerRequest.toFixed(5)}` +
    ` (total ${totalUsd === null ? "n/a" : "$" + totalUsd.toFixed(4)}, tokens in/out ${runs.reduce((s, r) => s + r.tokensIn, 0)}/${runs.reduce((s, r) => s + r.tokensOut, 0)})`,
);
console.log(
  `Sample size: ${set.cases.length} cases × ${repeat} run(s). One case moves a per-run rate by ${(100 / set.cases.length).toFixed(1)} points; ` +
    `small differences are not significant.`,
);

console.log(`\nGates (targets from evals/targets.json${comparable ? `, baseline ${baseline!.source}` : ""}):`);
if (!comparable)
  console.log(baseline ? `  baseline skipped: recorded on ${baseline.model}/${baseline.promptVersion}` : `  no baseline yet for ${providerName} (record one with --write-baseline)`);
for (const g of gates) console.log(`  ${g.ok ? "ok  " : "MISS"} ${g.name}: ${g.detail}`);

const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const file = join(outDir, `${stamp}-${set.caseSet}-v${set.version}-${providerName}.json`);
writeFileSync(
  file,
  JSON.stringify(
    { caseSet: set.caseSet, version: set.version, provider: providerName, model, promptVersion, repeat, at: new Date().toISOString(), costUsd: totalUsd, costPerRequestUsd: costPerRequest, metrics: m, rates: ratesOf(m), gates, runs: runs.map((r, i) => ({ ...r, metrics: perRun[i] })) },
    null,
    2,
  ),
);
console.log(`\nSaved ${file}`);

if (values["write-baseline"]) {
  const b: Baseline = {
    caseSet: set.caseSet,
    version: set.version,
    provider: providerName,
    model,
    promptVersion,
    source: process.env.GITHUB_RUN_ID ? `GitHub Actions run ${process.env.GITHUB_RUN_ID}` : `local run ${stamp}`,
    recordedAt: new Date().toISOString(),
    runs: repeat,
    rates: ratesOf(m),
    costPerRequestUsd: costPerRequest,
  };
  mkdirSync(dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, JSON.stringify(b, null, 2) + "\n");
  console.log(`Baseline written: ${baselinePath}`);
}

const failedGate = values.gate && gates.some((g) => !g.ok);
const failedCase = values["require-all"] && m.passed !== m.cases;
if (failedGate || failedCase) process.exit(1);
