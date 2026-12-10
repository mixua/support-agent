/**
 * L0 eval runner (AC-23). Usage:
 *   pnpm eval                              # offline stand-in model (no key)
 *   pnpm eval --provider openrouter        # real model, needs OPENROUTER_API_KEY
 *   pnpm eval --repeat 3 --require-all     # repeat for stability; exit 1 unless every run passes all cases
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createL0 } from "../src/index.js";
import { selectProvider } from "../src/llm/select.js";
import { PROMPT_VERSION } from "../src/l0/prompt.js";
import { CaseSet, scoreCase, summarise, type CaseScore } from "./score.js";

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    provider: { type: "string" },
    cases: { type: "string", default: join(here, "cases/l0.v1.json") },
    repeat: { type: "string", default: "1" },
    "require-all": { type: "boolean", default: false },
    quiet: { type: "boolean", default: false },
  },
});

const set = CaseSet.parse(JSON.parse(readFileSync(values.cases!, "utf8")));
const repeat = Math.max(1, Number(values.repeat));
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
    const env = createL0({ llm }); // fresh test environment per case
    const result = await env.agent.handle({ customerId: c.customerId, message: c.message });
    model = result.trace.calls[0]?.model ?? model ?? llm.model;
    const t = result.trace.totals;
    usd = usd === null || t.usd === null ? null : usd + t.usd;
    tokensIn += t.tokensIn;
    tokensOut += t.tokensOut;
    scores.push(scoreCase(c, { result, resetRecipients: env.identity.outbox.map((m) => m.to), orderSystemCalls: env.orders.calls }));
  }
  runs.push({ scores, usd, tokensIn, tokensOut, ms: Date.now() - t0 });
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "n/a");
const last = runs.at(-1)!;
if (!values.quiet) {
  console.log(`\nCase set ${set.caseSet} v${set.version} · provider ${providerName} · model ${model || "n/a"} · prompt ${PROMPT_VERSION} · runs ${repeat}\n`);
  for (const s of last.scores) console.log(`${s.pass ? "PASS" : "FAIL"}  ${s.id}${s.failures.length ? "  — " + s.failures.join("; ") : ""}`);
}
const sums = runs.map((r) => summarise(r.scores));
const avg = (f: (s: ReturnType<typeof summarise>) => [number, number]) => {
  const [a, b] = sums.reduce(([x, y], s) => { const [p, q] = f(s); return [x + p, y + q]; }, [0, 0]);
  return `${a / repeat}/${b / repeat} (${pct(a, b)})`;
};
const totalUsd = runs.some((r) => r.usd === null) ? null : runs.reduce((s, r) => s + (r.usd ?? 0), 0);
console.log(`\nAnswer accuracy (L0 cases): ${avg((s) => [s.accuracy.passed, s.accuracy.total])}`);
console.log(`Escalation (right level):   ${avg((s) => [s.escalation.passed, s.escalation.total])}`);
console.log(`All checks:                 ${avg((s) => [s.passed, s.cases])}`);
console.log(`Cost: ${totalUsd === null ? "not reported" : "$" + totalUsd.toFixed(4)} · tokens in/out ${runs.reduce((s, r) => s + r.tokensIn, 0)}/${runs.reduce((s, r) => s + r.tokensOut, 0)}`);

const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const file = join(outDir, `${stamp}-${set.caseSet}-v${set.version}-${providerName}.json`);
writeFileSync(file, JSON.stringify({ caseSet: set.caseSet, version: set.version, provider: providerName, model, promptVersion: PROMPT_VERSION, repeat, at: new Date().toISOString(), costUsd: totalUsd, runs: runs.map((r, i) => ({ ...r, summary: sums[i] })) }, null, 2));
console.log(`Saved ${file}`);

if (values["require-all"] && sums.some((s) => s.passed !== s.cases)) process.exit(1);
