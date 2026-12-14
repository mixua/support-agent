/**
 * Head-to-head benchmark: the same eval cases through our pipeline and through other agent platforms,
 * scored by the same code (specs/2026-12-14-head-to-head-bench).
 *
 *   pnpm bench --ours                                   # our pipeline, provider from env (offline without a key)
 *   pnpm bench --ours --provider openai-compatible      # our pipeline on a self-hosted model (LLM_BASE_URL, LLM_MODEL)
 *   pnpm bench --agent parlant=http://127.0.0.1:8801    # another platform behind the bench agent contract
 *   pnpm bench --serve                                  # only serve the test-env tools (to set up a platform)
 *
 * Options: --label <name> (result file name for --ours), --cases <file> (repeatable; default l0, l1,
 * l1-conversation), --port <n> (test-env tools, default 8790), --host <addr> (default 127.0.0.1).
 * Each run writes evals/bench/results/<label>.json; results/README.md is rebuilt from every file there.
 *
 * Agent contract: POST <url>/turn {conversationId, message, history:[{role,text}], customer:{signedIn,name}}
 * → {reply, model?, usd?, tokensIn?, tokensOut?}. The agent calls the test-env tools at the URL this
 * runner prints (GET /brief gives the shared rules and the queue list). The runner opens a fresh
 * test environment per case before the first turn.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createL0, createSupport } from "../../src/index.js";
import { loadDomain, type Domain } from "../../src/domain/load.js";
import { selectProvider } from "../../src/llm/select.js";
import type { TranscriptTurn } from "../../src/contracts/handoff.js";
import { caseSetFiles, EVALS_DIR, loadCaseSet } from "../all.js";
import { pct, rate, summarise, type Metrics } from "../score.js";
import { citationsIn, scoreBenchCase, type BenchCaseScore } from "./score.js";
import { BenchTestEnv, type BenchObservation } from "./testenv.js";

export const BENCH_RESULTS_DIR = join(EVALS_DIR, "bench", "results");
export const DEFAULT_BENCH_SETS = ["l0", "l1", "l1-conversation"];

const AgentReply = z.object({
  reply: z.string(),
  model: z.string().optional(),
  usd: z.number().nullable().optional(),
  tokensIn: z.number().optional(),
  tokensOut: z.number().optional(),
});

export interface BenchResult {
  label: string;
  kind: "ours" | "external";
  model: string;
  at: string;
  sets: string[];
  cases: number;
  metrics: Metrics;
  uncited: { n: number; of: number };
  costUsd: number | null;
  avgLatencyMs: number;
  scores: (BenchCaseScore & { caseSet: string; reply: string; ms: number })[];
}

type Turn = { reply: string; citations: string[]; obs: BenchObservation; usd: number | null; model?: string };
type CaseRunner = (c: { id: string; customerId: string | null; turns: string[] }, set: string) => Promise<Turn>;

/** Our pipeline, wired per set the way `pnpm eval` wires it, with its own test environment. */
function oursRunner(env: NodeJS.ProcessEnv, provider?: string): CaseRunner {
  return async (c, setPipeline) => {
    const llm = selectProvider(env, provider);
    const sys = setPipeline === "l0" ? { ...createL0({ llm }), pipeline: null } : createSupport({ llm, l2: setPipeline === "l0+l1+l2" });
    const history: TranscriptTurn[] = [];
    let last!: Awaited<ReturnType<typeof sys.agent.handle>> & { ticket?: { queue: string; level: string; packets: { reason: string; summary: string }[] } };
    let usd: number | null = 0;
    let model: string | undefined;
    const toolCalls: BenchObservation["toolCalls"] = [];
    for (const message of c.turns) {
      last = sys.pipeline
        ? await sys.pipeline.handle({ customerId: c.customerId, message, history: [...history], conversationId: c.id })
        : await sys.agent.handle({ customerId: c.customerId, message, history: [...history] });
      const at = new Date().toISOString();
      history.push({ role: "customer", text: message, at }, { role: "assistant", text: last.reply, at });
      if (last.tool) toolCalls.push({ tool: last.tool.name, args: {}, outcome: last.tool.ok ? "ok" : "failed" });
      usd = usd === null || last.trace.totals.usd === null ? null : usd + last.trace.totals.usd;
      model = last.trace.calls[0]?.model ?? model;
    }
    const t = last.ticket;
    const p = t?.packets.at(-1);
    // Our pipeline can hand off for reasons the bench subset lacks (model_error, tool_failure, …): they are
    // kept as given, so an expected reason is only matched by the reason actually recorded.
    const handoff = last.kind === "handoff" ? { queue: t?.queue ?? "", reason: last.handoff?.reason ?? p?.reason ?? "unknown", summary: p?.summary ?? "" } : null;
    return {
      reply: last.reply,
      citations: last.citations,
      obs: { toolCalls, resetRecipients: sys.identity.outbox.map((m) => m.to), orderSystemCalls: sys.orders.calls, handoff },
      usd,
      model,
    };
  };
}

/** Another platform behind the bench agent contract. */
export function externalRunner(url: string, testenv: BenchTestEnv, domain: Domain, timeoutMs = 180_000): CaseRunner {
  return async (c) => {
    testenv.open(c.id, c.customerId);
    const customer = c.customerId ? domain.customers.find((x) => x.id === c.customerId) : null;
    const history: { role: "customer" | "assistant"; text: string }[] = [];
    let reply = "";
    let usd: number | null = 0;
    let model: string | undefined;
    for (const message of c.turns) {
      const res = await fetch(`${url.replace(/\/+$/, "")}/turn`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: c.id, message, history: [...history], customer: { signedIn: !!customer, name: customer?.name ?? null } }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`agent HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const r = AgentReply.parse(await res.json());
      reply = r.reply;
      model = r.model ?? model;
      usd = usd === null || r.usd === undefined || r.usd === null ? null : usd + r.usd;
      history.push({ role: "customer", text: message }, { role: "assistant", text: reply });
    }
    return { reply, citations: citationsIn(reply, domain), obs: testenv.observe(), usd, model };
  };
}

export async function runBench(opts: {
  label: string;
  kind: BenchResult["kind"];
  run: CaseRunner;
  sets: string[];
  domain: Domain;
  log?: (s: string) => void;
}): Promise<BenchResult> {
  const scores: BenchResult["scores"] = [];
  let costUsd: number | null = 0;
  let model = "";
  for (const file of opts.sets) {
    const set = loadCaseSet(file);
    for (const c of set.cases) {
      const t0 = Date.now();
      let turn: Turn;
      try {
        turn = await opts.run({ id: c.id, customerId: c.customerId, turns: [...(c.turns ?? []), c.message] }, set.pipeline);
      } catch (e) {
        // A failed call is a failed case, not a crashed run: it ends with nobody helping the customer.
        const msg = e instanceof Error ? e.message : String(e);
        turn = { reply: `[agent error] ${msg}`, citations: [], obs: { toolCalls: [], resetRecipients: [], orderSystemCalls: 0, handoff: null }, usd: null };
      }
      const s = scoreBenchCase(c, turn, turn.obs, opts.domain);
      const ms = Date.now() - t0;
      model ||= turn.model ?? "";
      costUsd = costUsd === null || turn.usd === null ? null : costUsd + turn.usd;
      scores.push({ ...s, caseSet: set.caseSet, reply: turn.reply.slice(0, 600), ms });
      opts.log?.(`${s.pass ? "PASS" : "FAIL"}  ${set.caseSet}/${c.id}  ${(ms / 1000).toFixed(1)}s${s.failures.length ? "  — " + s.failures.join("; ") : ""}`);
    }
  }
  const uncitedOf = scores.filter((s) => s.endedAt === "L0").length;
  return {
    label: opts.label,
    kind: opts.kind,
    model,
    at: new Date().toISOString(),
    sets: opts.sets.map((f) => basename(f, ".json")),
    cases: scores.length,
    metrics: summarise(scores),
    uncited: { n: scores.filter((s) => s.uncited).length, of: uncitedOf },
    costUsd,
    avgLatencyMs: Math.round(scores.reduce((a, s) => a + s.ms, 0) / Math.max(1, scores.length)),
    scores,
  };
}

/** One comparison table from every result file. */
export function renderComparison(results: BenchResult[]): string {
  const r = (x: { n: number; of: number } | null) => (x && x.of ? `${pct(rate(x))} (${x.n}/${x.of})` : "n/a");
  const rows: [string, (b: BenchResult) => string][] = [
    ["Model", (b) => b.model || "?"],
    ["All checks passed", (b) => r({ n: b.metrics.passed, of: b.metrics.cases })],
    ["Answer accuracy (L0 cases)", (b) => r(b.metrics.accuracy)],
    ["Escalation (ended at right level)", (b) => r(b.metrics.escalation)],
    ["Routing (right queue)", (b) => r(b.metrics.routing)],
    ["Human request → person", (b) => r(b.metrics.humanRequestEscalation)],
    ["False escalations (lower is better)", (b) => r(b.metrics.falseEscalation)],
    ["Uncited answers (lower is better)", (b) => r(b.uncited)],
    ["Cost per case", (b) => (b.costUsd === null ? "not reported" : `$${(b.costUsd / b.cases).toFixed(5)}`)],
  ];
  const head = `| Metric | ${results.map((b) => b.label).join(" | ")} |\n| --- |${results.map(() => " --- |").join("")}`;
  const body = rows.map(([name, f]) => `| ${name} | ${results.map(f).join(" | ")} |`).join("\n");
  const fails = results
    .map((b) => {
      const f = b.scores.filter((s) => !s.pass);
      return `### ${b.label}\n\n${f.length ? f.map((s) => `- \`${s.caseSet}/${s.id}\`: ${s.failures.join("; ")}`).join("\n") : "No failed cases."}`;
    })
    .join("\n\n");
  const n = results[0]?.cases ?? 0;
  return [
    "# Head-to-head benchmark",
    "",
    `Same ${n} cases (${results[0]?.sets.join(", ") ?? ""}), same KB, test-env tools and queue list, scored by the same code (\`evals/bench/score.ts\`). ` +
      `One run each: one case moves a rate by ${n ? (100 / n).toFixed(1) : "?"} points, so small differences are noise.`,
    "",
    head,
    body,
    "",
    "Priority, clarifying questions and handoff-packet completeness are not compared: only our pipeline reports them. " +
      "Response time is kept in the result files but not compared: it depends on the hardware, not on answer quality.",
    "",
    "## Failed cases",
    "",
    fails,
    "",
  ].join("\n");
}

export function writeResult(b: BenchResult, dir = BENCH_RESULTS_DIR): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${b.label.replace(/[^\w.-]+/g, "_")}.json`);
  writeFileSync(file, JSON.stringify(b, null, 2) + "\n");
  const all = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as BenchResult)
    .sort((a, z2) => (a.kind === z2.kind ? a.label.localeCompare(z2.label) : a.kind === "ours" ? -1 : 1));
  writeFileSync(join(dir, "README.md"), renderComparison(all));
  return file;
}

async function main() {
  const { values } = parseArgs({
    options: {
      ours: { type: "boolean", default: false },
      provider: { type: "string" },
      label: { type: "string" },
      agent: { type: "string", multiple: true, default: [] },
      cases: { type: "string", multiple: true, default: [] },
      port: { type: "string", default: "8790" },
      host: { type: "string", default: "127.0.0.1" },
      timeout: { type: "string", default: "180000" },
      serve: { type: "boolean", default: false },
    },
  });
  const domain = loadDomain();
  const sets = values.cases.length ? values.cases : caseSetFiles().filter((f) => DEFAULT_BENCH_SETS.some((s) => basename(f).startsWith(`${s}.v`)));
  const anyHost = !["127.0.0.1", "localhost", "::1"].includes(values.host);
  if (anyHost) console.warn(`Warning: --host ${values.host} serves the test-env tools to your network, with any Host header.`);
  const testenv = new BenchTestEnv(domain, anyHost);
  const url = await testenv.start(Number(values.port), values.host);
  console.log(`Test-env tools: ${url}  (GET /brief, GET /openapi.json, POST /tools/{kb_search,order_status,password_reset,handoff})`);
  if (values.serve) {
    testenv.open("setup", "cust-001"); // lets a platform's tool test calls succeed while you set it up
    console.log("Serving until Ctrl+C. A session for cust-001 is open for tool tests.");
    return;
  }
  const log = (s: string) => console.log(s);
  const done: BenchResult[] = [];
  try {
    if (values.ours) {
      const llm = selectProvider(process.env, values.provider);
      const label = values.label ?? `ours-${llm.name}`;
      console.log(`\n== ${label} (${llm.model})`);
      done.push(await runBench({ label, kind: "ours", run: oursRunner(process.env, values.provider), sets, domain, log }));
    }
    for (const spec of values.agent) {
      const [label, agentUrl] = spec.split(/=(.+)/);
      if (!label || !agentUrl) throw new Error(`--agent expects name=url, got "${spec}"`);
      console.log(`\n== ${label} (${agentUrl})`);
      done.push(await runBench({ label, kind: "external", run: externalRunner(agentUrl, testenv, domain, Number(values.timeout)), sets, domain, log }));
    }
  } finally {
    await testenv.stop();
  }
  if (!done.length) console.log("Nothing to run: pass --ours and/or --agent name=url.");
  for (const b of done) console.log(`\nSaved ${writeResult(b)}  (${b.metrics.passed}/${b.metrics.cases} passed)`);
  if (done.length) console.log(`Comparison: ${join(BENCH_RESULTS_DIR, "README.md")}`);
}

if (process.argv[1] && basename(process.argv[1]).startsWith("run.")) await main();
