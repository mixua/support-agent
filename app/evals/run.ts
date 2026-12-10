/**
 * Eval runner (L0 AC-23, L1 AC-19, L2 AC-19, eval-report AC-1..AC-11; criteria in specs/ROADMAP.md).
 *   pnpm eval                                   # every case set → one report, evals/results/report-<provider>.{md,json,html}
 *   pnpm eval --provider openrouter --repeat 2  # real model, needs OPENROUTER_API_KEY
 *   pnpm eval --cases evals/cases/l1.v1.json    # one set only, console + results JSON
 *   pnpm eval --gate                            # exit 1 if a target or the baseline is missed
 *   pnpm eval --require-all                     # exit 1 unless every case passes (offline CI)
 *   pnpm eval --write-baseline                  # record this run as the baseline of each set (commit it)
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CaseSet, pct, rate, Targets, type Ratio } from "./score.js";
import { buildReport, renderHtml, renderMarkdown } from "./report.js";
import { baselineOf, runSuite, type SuiteResult } from "./suite.js";

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    provider: { type: "string" },
    cases: { type: "string" },
    repeat: { type: "string", default: "1" },
    gate: { type: "boolean", default: false },
    "require-all": { type: "boolean", default: false },
    "write-baseline": { type: "boolean", default: false },
    quiet: { type: "boolean", default: false },
  },
});

const targets = Targets.parse(JSON.parse(readFileSync(join(here, "targets.json"), "utf8")));
const repeat = Number(values.repeat);
if (!Number.isInteger(repeat) || repeat < 1) {
  console.error(`--repeat must be a whole number >= 1, got "${values.repeat}"`);
  process.exit(1);
}
const files = values.cases
  ? [values.cases]
  : readdirSync(join(here, "cases"))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map((f) => join(here, "cases", f));
if (!files.length) {
  console.error("No case sets in evals/cases/");
  process.exit(1);
}

const suites: SuiteResult[] = [];
for (const f of files) {
  const set = CaseSet.parse(JSON.parse(readFileSync(f, "utf8")));
  suites.push(await runSuite(set, { provider: values.provider, repeat, targets, baselinesDir: join(here, "baselines") }));
}

const outDir = join(here, "results");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const provider = suites[0]!.provider;

if (values.cases) printSuite(suites[0]!);
else {
  const report = buildReport(suites, targets);
  const md = renderMarkdown(report);
  const base = join(outDir, `report-${provider}`);
  writeFileSync(`${base}.json`, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(`${base}.md`, md);
  writeFileSync(`${base}.html`, renderHtml(report));
  if (!values.quiet) console.log(md);
  console.log(`Report: ${base}.md · .json · .html`);
}

for (const s of suites) {
  const file = join(outDir, `${stamp}-${s.caseSet}-v${s.version}-${s.provider}.json`);
  const { runs, baseline: _b, baselinePath: _p, ...summary } = s;
  writeFileSync(file, JSON.stringify({ ...summary, at: new Date().toISOString(), runs: runs.map(({ scores, ...r }) => ({ ...r, scores })) }, null, 2));
  if (values.cases) console.log(`\nSaved ${file}`);
  if (values["write-baseline"]) {
    const source = process.env.GITHUB_RUN_ID ? `GitHub Actions run ${process.env.GITHUB_RUN_ID}` : `local run ${stamp}`;
    mkdirSync(dirname(s.baselinePath), { recursive: true });
    const b = baselineOf(s, source);
    writeFileSync(s.baselinePath, JSON.stringify(b, null, 2) + "\n");
    // Printed too: CI logs are readable where the uploaded artifact is not.
    console.log(`Baseline written: ${s.baselinePath}\n${JSON.stringify(b)}`);
  }
}

const failedGate = values.gate && suites.some((s) => s.gates.some((g) => !g.ok));
const failedCase = values["require-all"] && suites.some((s) => s.metrics.passed !== s.metrics.cases);
if (failedGate || failedCase) process.exit(1);

function printSuite(s: SuiteResult) {
  const m = s.metrics;
  const line = (label: string, r: Ratio | null) =>
    console.log(`${label.padEnd(34)} ${r ? `${r.n}/${r.of}`.padEnd(8) + pct(rate(r)) : "n/a (no cases for this metric)"}`);
  if (!values.quiet) {
    console.log(`\nCase set ${s.caseSet} v${s.version} (${s.pipeline}) · provider ${s.provider} · model ${s.model} · prompt ${s.promptVersion} · runs ${s.repeat}\n`);
    for (const c of s.runs.at(-1)!.scores) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.id}${c.failures.length ? "  — " + c.failures.join("; ") : ""}`);
    console.log("");
  }
  line("Answer accuracy (L0 cases)", m.accuracy);
  line("Escalation (ended at right level)", m.escalation);
  line("Routing (right queue)", m.routing);
  line("Tickets complete", m.ticketComplete);
  line("Specialist packets complete (L2)", m.specialistComplete);
  line("Human request → person", m.humanRequestEscalation);
  line("False escalations", m.falseEscalation);
  line("Resolved without a person", m.selfServed);
  line("Clarifying question (not resolved)", m.clarified);
  line("All checks", { n: m.passed, of: m.cases });
  const tokensIn = s.runs.reduce((a, r) => a + r.tokensIn, 0);
  const tokensOut = s.runs.reduce((a, r) => a + r.tokensOut, 0);
  console.log(
    `Cost per request                   ${s.costPerRequestUsd === null ? "not reported" : "$" + s.costPerRequestUsd.toFixed(5)}` +
      ` (total ${s.costUsd === null ? "n/a" : "$" + s.costUsd.toFixed(4)}, tokens in/out ${tokensIn}/${tokensOut})`,
  );
  console.log(
    `Sample size: ${s.cases} cases × ${s.repeat} run(s). One case moves a per-run rate by ${(100 / s.cases).toFixed(1)} points; small differences are not significant.`,
  );
  console.log(`\nGates (targets from evals/targets.json${s.baselineComparable ? `, baseline ${s.baseline!.source}` : ""}):`);
  if (!s.baselineComparable)
    console.log(s.baseline ? `  baseline skipped: recorded on ${s.baseline.model}/${s.baseline.promptVersion}` : `  no baseline yet for ${s.provider} (record one with --write-baseline)`);
  for (const g of s.gates) console.log(`  ${g.ok ? "ok  " : "MISS"} ${g.name}: ${g.detail}`);
}
