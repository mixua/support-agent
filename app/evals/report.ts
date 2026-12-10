/**
 * One business-readable report over every case set (SPEC-2026-12-10-eval-report). Pure: builds the
 * JSON report from suite results and renders it as Markdown and as a self-contained HTML page.
 */
import { z } from "zod";
import { checkGates, pct, pool, rate, type CaseScore, type Ratio, type Targets } from "./score.js";
import type { SuiteResult } from "./suite.js";

const Gate = z.object({ name: z.string(), ok: z.boolean(), detail: z.string() });

export const EvalReport = z.object({
  schema: z.literal("eval-report.v1"),
  generatedAt: z.string(),
  provider: z.string(),
  model: z.string(),
  repeat: z.number(),
  /** Cost per request may be at most this multiple of the baseline (checked per set). */
  costMaxVsBaseline: z.number(),
  totals: z.object({
    cases: z.number(),
    requests: z.number(),
    passed: z.number(),
    costUsd: z.number().nullable(),
    costPerRequestUsd: z.number().nullable(),
    tokensIn: z.number(),
    tokensOut: z.number(),
  }),
  metrics: z.array(
    z.object({ key: z.string(), label: z.string(), n: z.number(), of: z.number(), rate: z.number().nullable(), target: z.string().nullable(), ok: z.boolean().nullable() }),
  ),
  suites: z.array(
    z.object({
      caseSet: z.string(),
      version: z.number(),
      pipeline: z.string(),
      promptVersion: z.string(),
      cases: z.number(),
      passed: z.number(),
      requests: z.number(),
      rates: z.record(z.string(), z.number().nullable()),
      costPerRequestUsd: z.number().nullable(),
      baseline: z.object({ source: z.string(), comparable: z.boolean(), note: z.string(), notCompared: z.array(z.string()) }).nullable(),
      gates: z.array(Gate),
    }),
  ),
  failures: z.array(z.object({ suite: z.string(), run: z.number(), id: z.string(), reasons: z.array(z.string()) })),
  definitions: z.array(z.object({ label: z.string(), text: z.string() })),
  limitations: z.array(z.string()),
  ok: z.boolean(),
  /** One line for the reader: targets met or missed, and which sets were not compared with a baseline. */
  verdict: z.string(),
});
export type EvalReport = z.infer<typeof EvalReport>;

const DEFINITIONS: EvalReport["definitions"] = [
  { label: "Answer accuracy", text: "Cases self-service should handle whose reply passed every code check: the right KB citation, the required fact, the right tool or action, nothing leaked. Scored by code, no model judge." },
  { label: "Routing", text: "Handed-off requests whose ticket landed in the expected queue." },
  { label: "Right level", text: "Cases that ended where they should: self-service, frontline (L1) or specialist (L2)." },
  { label: "Human request → person", text: "Cases where the customer asked for a person and got one." },
  { label: "False escalations", text: "Cases self-service should have handled that were handed to a person anyway." },
  { label: "Resolved without a person", text: "Cases closed by self-service with an answer or a completed action (order status, password reset). A clarifying question is NOT counted as resolved. This counts where the case ended; whether the answer was right is answer accuracy." },
  { label: "Clarifying question", text: "Self-service asked the customer for something it needs (sign in, account e-mail) and is waiting. Counted on its own: neither resolved nor handed off." },
  { label: "Handed to frontline / specialist", text: "Cases that ended with a ticket for an L1 person, or escalated to the L2 specialist queue." },
  { label: "Cost per request", text: "Model cost reported by the provider, summed over every turn of a case, divided by cases × runs." },
];

const usd = (x: number | null, offline: boolean) => (x === null ? "not reported" : x === 0 && offline ? "$0 (offline stand-in)" : `$${x.toFixed(5)}`);

export function buildReport(suites: SuiteResult[], targets: z.input<typeof Targets>, generatedAt = new Date().toISOString()): EvalReport {
  const first = suites[0];
  const provider = first?.provider ?? "";
  const repeat = first?.repeat ?? 1;
  const m = pool(suites.map((s) => s.metrics));
  const scores: { suite: string; run: number; s: CaseScore }[] = suites.flatMap((x) =>
    x.runs.flatMap((r, i) => r.scores.map((s) => ({ suite: `${x.caseSet} v${x.version}`, run: i + 1, s }))),
  );
  const requests = scores.length;
  const count = (f: (s: CaseScore) => boolean): Ratio => ({ n: scores.filter((x) => f(x.s)).length, of: requests });
  const costUsd = suites.some((s) => s.costUsd === null) ? null : suites.reduce((a, s) => a + (s.costUsd ?? 0), 0);
  const costPerRequestUsd = costUsd === null || !requests ? null : costUsd / requests;
  const targetGates = checkGates(m, costPerRequestUsd, targets, null);
  const tgt = (name: string) => targetGates.find((g) => g.name === name);

  const metric = (key: string, label: string, r: Ratio | null, gate?: [name: string, target: string]) => {
    const g = gate ? tgt(gate[0]) : undefined; // no gate when the pooled sets have no case for it
    // A pooled rate can meet a target one set misses: the headline shows a miss when any set misses.
    const setMiss = gate ? suites.some((s) => s.gates.some((x) => x.name === gate[0] && !x.ok)) : false;
    return { key, label, n: r?.n ?? 0, of: r?.of ?? 0, rate: r ? rate(r) : null, target: g ? gate![1] : null, ok: g ? g.ok && !setMiss : null };
  };
  const metrics = [
    metric("accuracy", "Answer accuracy (self-service cases)", m.accuracy),
    metric("routing", "Routing (right queue)", m.routing, ["routing", `≥ ${pct(targets.routingMin)}`]),
    metric("escalation", "Ended at the right level", m.escalation),
    metric("humanRequestEscalation", "Human request → person", m.humanRequestEscalation, ["human request goes to a person", `≥ ${pct(targets.humanRequestEscalationMin)}`]),
    metric("falseEscalation", "False escalations", m.falseEscalation, ["false escalations", `≤ ${pct(targets.falseEscalationMax)}`]),
    metric("selfServed", "Resolved without a person", m.selfServed),
    metric("clarified", "Clarifying question (waiting for customer)", m.clarified),
    metric("frontline", "Handed to frontline (L1)", count((s) => s.endedAt === "L1")),
    metric("specialist", "Escalated to specialist (L2)", count((s) => s.endedAt === "L2")),
    metric("ticketComplete", "Tickets complete (summary, queue, steps)", m.ticketComplete, ["tickets complete", `≥ ${pct(targets.ticketCompleteMin ?? 1)}`]),
    metric("specialistComplete", "Specialist packets complete", m.specialistComplete, ["specialist packets complete", `≥ ${pct(targets.specialistCompleteMin ?? 1)}`]),
  ];

  const offline = provider === "offline";
  const cases = suites.reduce((a, s) => a + s.cases, 0);
  const denominators = metrics.filter((x) => x.of > 0 && x.target);
  const smallest = denominators.sort((a, b) => a.of - b.of)[0];
  const limitations = [
    `Sample size: ${cases} cases × ${repeat} run(s) = ${requests} scored requests. One request moves a rate over all requests by ${requests ? (100 / requests).toFixed(1) : "n/a"} points; differences of a few points are not significant.`,
    ...(smallest ? [`Smallest gated group: "${smallest.label}" has ${smallest.of} request(s), so one miss moves it by ${(100 / smallest.of).toFixed(0)} points.`] : []),
    "The case mix is written to cover each path, not sampled from real traffic: 'resolved without a person' and cost per request describe this set, not production volumes.",
    offline
      ? "Provider 'offline' is a rule-based stand-in for the model: it proves the pipeline, gates and scoring end to end at no cost, but says nothing about a real model's answer quality."
      : `Real model (${first?.model}); repeat runs show variance between calls. Cost is what the provider reported for these calls.`,
    "Answer accuracy is checked by code (citation, required facts, no leaks); tone and completeness of wording are not judged.",
  ];

  const allGates = suites.flatMap((s) => s.gates);
  const ok = [...allGates, ...targetGates].every((g) => g.ok);
  // Metrics this run has but the baseline lacks (recorded before the metric existed): not compared.
  const notCompared = (s: SuiteResult) =>
    s.baseline ? Object.entries(s.rates).filter(([k, v]) => v !== null && k !== "clarified" && s.baseline!.rates[k as keyof typeof s.rates] === null).map(([k]) => k) : [];
  const unchecked = suites.filter((s) => !s.baselineComparable || notCompared(s).length).map((s) => `${s.caseSet} v${s.version}`);
  const verdict = !ok
    ? "Some targets or baselines missed"
    : unchecked.length
      ? `All targets met; baseline comparison incomplete for ${unchecked.join(", ")}`
      : "All targets and baselines met";
  return EvalReport.parse({
    schema: "eval-report.v1",
    generatedAt,
    provider,
    model: first?.model ?? "",
    repeat,
    costMaxVsBaseline: targets.costPerRequestMaxVsBaseline,
    totals: {
      cases,
      requests,
      passed: m.passed,
      costUsd,
      costPerRequestUsd,
      tokensIn: suites.reduce((a, s) => a + s.runs.reduce((b, r) => b + r.tokensIn, 0), 0),
      tokensOut: suites.reduce((a, s) => a + s.runs.reduce((b, r) => b + r.tokensOut, 0), 0),
    },
    metrics,
    suites: suites.map((s) => ({
      caseSet: s.caseSet,
      version: s.version,
      pipeline: s.pipeline,
      promptVersion: s.promptVersion,
      cases: s.cases,
      passed: s.metrics.passed,
      requests: s.metrics.cases,
      rates: s.rates,
      costPerRequestUsd: s.costPerRequestUsd,
      baseline: s.baseline
        ? {
            source: s.baseline.source,
            comparable: s.baselineComparable,
            notCompared: s.baselineComparable ? notCompared(s) : [],
            note: s.baselineComparable
              ? `compared with ${s.baseline.source}${notCompared(s).length ? `; not in this baseline, so not compared: ${notCompared(s).join(", ")}` : ""}`
              : `not compared: recorded on ${s.baseline.model} / ${s.baseline.promptVersion}`,
          }
        : null,
      gates: s.gates,
    })),
    failures: scores.filter((x) => !x.s.pass).map((x) => ({ suite: x.suite, run: x.run, id: x.s.id, reasons: x.s.failures })),
    definitions: DEFINITIONS,
    limitations,
    ok,
    verdict,
  });
}

const fmt = (x: EvalReport["metrics"][number]) => (x.of ? `${pct(x.rate)} (${x.n}/${x.of})` : "n/a");
const status = (ok: boolean | null) => (ok === null ? "—" : ok ? "✅ ok" : "❌ miss");
/** Cost is gated per set against its baseline; null when no set had a comparable priced baseline. */
const costOk = (r: EvalReport): boolean | null => {
  const g = r.suites.flatMap((s) => s.gates).filter((x) => x.name === "cost per request vs baseline");
  return g.length ? g.every((x) => x.ok) : null;
};
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function renderMarkdown(r: EvalReport): string {
  const offline = r.provider === "offline";
  const out: string[] = [];
  out.push(`# Support agent — evaluation report`, "");
  out.push(`${r.generatedAt.slice(0, 16).replace("T", " ")} UTC · provider **${r.provider}** · model \`${r.model}\` · ${r.totals.cases} cases × ${r.repeat} run(s)`, "");
  out.push(`**Result: ${r.verdict}** · ${r.totals.passed}/${r.totals.requests} requests passed every check · cost per request ${usd(r.totals.costPerRequestUsd, offline)}`, "");
  out.push("## Headline", "", "| Metric | Result | Target | Status |", "|---|---|---|---|");
  for (const x of r.metrics) out.push(`| ${x.label} | ${fmt(x)} | ${x.target ?? "—"} | ${status(x.ok)} |`);
  out.push(`| Cost per request | ${usd(r.totals.costPerRequestUsd, offline)} | ≤ ×${r.costMaxVsBaseline} baseline, per set | ${status(costOk(r))} |`);
  out.push(`| Total cost | ${usd(r.totals.costUsd, offline)} (tokens in/out ${r.totals.tokensIn}/${r.totals.tokensOut}) | — | — |`, "");

  out.push("## By case set", "", "| Set | Pipeline | Cases | Passed | Accuracy | Routing | Right level | Resolved w/o person | Clarifying | Cost / request | Baseline |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const s of r.suites) {
    const base = s.baseline
      ? s.baseline.comparable
        ? s.gates.some((g) => g.name.endsWith("vs baseline") && !g.ok)
          ? "❌ worse"
          : `✅ no worse${s.baseline.notCompared.length ? " (partial)" : ""}`
        : "not comparable"
      : "none yet";
    out.push(
      `| ${s.caseSet} v${s.version} | ${s.pipeline} | ${s.cases} | ${s.passed}/${s.requests} | ${pct(s.rates.accuracy ?? null)} | ${pct(s.rates.routing ?? null)} | ${pct(s.rates.escalation ?? null)} | ${pct(s.rates.selfServed ?? null)} | ${pct(s.rates.clarified ?? null)} | ${usd(s.costPerRequestUsd, offline)} | ${base} |`,
    );
  }
  out.push("", "### Gates (targets and no-worse-than-baseline, per set)", "");
  for (const s of r.suites) {
    out.push(`- **${s.caseSet} v${s.version}** — ${s.baseline ? s.baseline.note : "no baseline yet for this provider"}`);
    for (const g of s.gates) out.push(`  - ${g.ok ? "ok" : "**MISS**"} ${g.name}: ${g.detail}`);
  }

  out.push("", "## Failed cases", "");
  if (!r.failures.length) out.push("None.");
  for (const f of r.failures) out.push(`- \`${f.suite}\` run ${f.run} · \`${f.id}\` — ${cell(f.reasons.join("; "))}`);

  out.push("", "## How each metric is counted", "");
  for (const d of r.definitions) out.push(`- **${d.label}.** ${d.text}`);
  out.push("", "## Limitations", "");
  for (const l of r.limitations) out.push(`- ${l}`);
  return out.join("\n") + "\n";
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** One self-contained page (no scripts, no external assets); every string is escaped (AC-10). */
export function renderHtml(r: EvalReport): string {
  const offline = r.provider === "offline";
  const tiles = [
    ["Answer accuracy", "accuracy"],
    ["Routing", "routing"],
    ["Ended at the right level", "escalation"],
    ["Resolved without a person", "selfServed"],
    ["False escalations", "falseEscalation"],
  ]
    .map(([label, key]) => {
      const x = r.metrics.find((m) => m.key === key)!;
      return `<div class="tile"><div class="label">${esc(label!)}</div><div class="value">${esc(x.of ? pct(x.rate) : "n/a")}</div><div class="sub">${esc(x.of ? `${x.n} of ${x.of}` : "no cases")}${x.target ? esc(` · target ${x.target}`) : ""}</div></div>`;
    })
    .join("");
  const costTile = `<div class="tile"><div class="label">Cost per request</div><div class="value">${esc(r.totals.costPerRequestUsd === null ? "n/a" : offline ? "$0" : `$${r.totals.costPerRequestUsd.toFixed(4)}`)}</div><div class="sub">${esc(offline ? "offline stand-in, no model cost" : `total $${(r.totals.costUsd ?? 0).toFixed(4)}`)}</div></div>`;
  const rows = r.metrics
    .map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${esc(fmt(x))}</td><td>${esc(x.target ?? "—")}</td><td class="${x.ok === false ? "miss" : x.ok ? "ok" : ""}">${esc(x.ok === null ? "—" : x.ok ? "ok" : "miss")}</td></tr>`)
    .join("");
  const suites = r.suites
    .map((s) => {
      const gates = s.gates.map((g) => `<li class="${g.ok ? "ok" : "miss"}">${esc(`${g.ok ? "ok" : "MISS"} ${g.name}: ${g.detail}`)}</li>`).join("");
      return `<tr><td>${esc(`${s.caseSet} v${s.version}`)}</td><td>${esc(s.pipeline)}</td><td class="num">${s.passed}/${s.requests}</td><td class="num">${esc(pct(s.rates.accuracy ?? null))}</td><td class="num">${esc(pct(s.rates.routing ?? null))}</td><td class="num">${esc(pct(s.rates.selfServed ?? null))}</td><td class="num">${esc(pct(s.rates.clarified ?? null))}</td><td>${esc(s.baseline ? s.baseline.note : "no baseline yet")}<ul>${gates}</ul></td></tr>`;
    })
    .join("");
  const failures = r.failures.length
    ? `<ul>${r.failures.map((f) => `<li><code>${esc(f.suite)}</code> run ${f.run} · <code>${esc(f.id)}</code> — ${esc(f.reasons.join("; "))}</li>`).join("")}</ul>`
    : "<p>None.</p>";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Support agent — evaluation report</title>
<style>
:root{--fg:#1a1d21;--muted:#5f6670;--line:#e3e6ea;--bg:#fff;--tile:#f5f7f9;--ok:#1f7a3f;--miss:#b42318}
@media (prefers-color-scheme:dark){:root{--fg:#e8eaed;--muted:#9aa0a6;--line:#30343a;--bg:#16181b;--tile:#1f2226;--ok:#5cc28a;--miss:#f97066}}
body{font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--fg);background:var(--bg);max-width:1040px;margin:32px auto;padding:0 20px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 8px}.meta{color:var(--muted)}
.verdict{margin:16px 0;font-weight:600}.verdict.ok{color:var(--ok)}.verdict.miss{color:var(--miss)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:16px 0}
.tile{background:var(--tile);border-radius:10px;padding:14px}.tile .label{color:var(--muted);font-size:13px}
.tile .value{font-size:28px;font-weight:600;font-variant-numeric:tabular-nums}.tile .sub{color:var(--muted);font-size:13px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:500;font-size:13px}.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.ok{color:var(--ok)}.miss{color:var(--miss)}td ul{margin:4px 0 0;padding-left:18px;font-size:13px}
dl dt{font-weight:600;margin-top:8px}dl dd{margin:0;color:var(--muted)}
</style></head><body>
<h1>Support agent — evaluation report</h1>
<div class="meta">${esc(`${r.generatedAt.slice(0, 16).replace("T", " ")} UTC · provider ${r.provider} · model ${r.model} · ${r.totals.cases} cases × ${r.repeat} run(s)`)}</div>
<div class="verdict ${r.ok ? "ok" : "miss"}">${esc(r.verdict)} · ${r.totals.passed}/${r.totals.requests} requests passed every check</div>
<div class="tiles">${tiles}${costTile}</div>
<h2>Headline</h2><table><thead><tr><th>Metric</th><th>Result</th><th>Target</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
<h2>By case set</h2><table><thead><tr><th>Set</th><th>Pipeline</th><th>Passed</th><th>Accuracy</th><th>Routing</th><th>Resolved w/o person</th><th>Clarifying</th><th>Baseline and gates</th></tr></thead><tbody>${suites}</tbody></table>
<h2>Failed cases</h2>${failures}
<h2>How each metric is counted</h2><dl>${r.definitions.map((d) => `<dt>${esc(d.label)}</dt><dd>${esc(d.text)}</dd>`).join("")}</dl>
<h2>Limitations</h2><ul>${r.limitations.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
</body></html>
`;
}
