/**
 * Web demo API (SPEC-2026-12-10-demo-walkthrough): one test environment per server process, wrapped
 * in a small JSON API and the static front end in `app/web/`. No framework, no new dependency.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createSupport, specialistPacket, specialistPacketGaps, type SupportTurn } from "../index.js";
import type { TranscriptTurn } from "../contracts/index.js";
import type { Ticket } from "../contracts/ticket.js";
import type { LLMProvider } from "../llm/provider.js";
import type { Clock } from "../adapters/env.js";
import { EvalReport, buildReport } from "../../evals/report.js";
import { Baseline } from "../../evals/score.js";
import { runSuite } from "../../evals/suite.js";
import { BASELINES_DIR, caseSetFiles, loadCaseSet, loadTargets, RESULTS_DIR, writeReport } from "../../evals/all.js";

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web");
const STATIC: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
};
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_MESSAGE_CHARS = 2000;

const ChatBody = z.object({
  conversationId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  customerId: z.string().max(64).nullable(),
  message: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
});

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface DemoAppOptions {
  llm?: LLMProvider;
  clock?: Clock;
  /** Where eval reports are read from and written to (tests use a temp dir). */
  resultsDir?: string;
  /** Accept any Host header. Only for a deliberate non-loopback bind (`HOST=…`); by default only
   *  localhost names are served, which stops DNS-rebinding pages from reading or driving the API. */
  allowAnyHost?: boolean;
}

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
/** Bounds for a long-running demo process: oldest conversations are dropped, history is trimmed. */
export const MAX_CONVERSATIONS = 200;
export const MAX_HISTORY_TURNS = 40;

/** Level that ended the turn, as the chat shows it. */
export function levelOf(t: SupportTurn): "L0" | "L1" | "L2" {
  return t.ticket?.level ?? (t.kind === "handoff" ? "L1" : "L0");
}

export function createDemoApp(opts: DemoAppOptions = {}) {
  const resultsDir = opts.resultsDir ?? RESULTS_DIR;
  let env = createSupport({ llm: opts.llm, clock: opts.clock });
  let conversations = new Map<string, { customerId: string | null; history: TranscriptTurn[] }>();
  let evalRunning = false;

  const queueLabel = (queue: string) =>
    env.domain.routing.specialist?.queue === queue
      ? env.domain.routing.specialist.queueLabel
      : (env.domain.routing.categories.find((c) => c.queue === queue)?.queueLabel ?? queue);

  /** What the customer's chat may show (AC-2, AC-10): no packet, no brief, no internal notes. */
  function chatView(t: SupportTurn) {
    const kb = new Map(env.domain.kb.map((a) => [a.id, a.title]));
    return {
      kind: t.kind,
      level: levelOf(t),
      intent: t.intent,
      reply: t.reply,
      citations: t.citations.map((id) => ({ id, title: kb.get(id) ?? id })),
      tool: t.tool ? { name: t.tool.name, ok: t.tool.ok, summary: t.tool.summary } : null,
      ticket: t.ticket ? { id: t.ticket.id, level: t.ticket.level, queue: t.ticket.queue, queueLabel: queueLabel(t.ticket.queue) } : null,
      cost: t.trace.totals,
      model: t.trace.calls.at(-1)?.model ?? env.llm.model,
    };
  }

  /** The packet that put the ticket where it is: the latest L1 → L2 packet on an escalated ticket.
   *  A later follow-up appends an L1 packet, which must not lower the priority or change the reason. */
  const currentPacket = (t: Ticket) => (t.level === "L2" ? specialistPacket(t) : undefined) ?? t.packets.at(-1)!;

  function ticketSummary(t: Ticket) {
    const p = currentPacket(t);
    return {
      id: t.id,
      level: t.level,
      status: t.status,
      queue: t.queue,
      queueLabel: queueLabel(t.queue),
      customer: p.customer.name ?? "Anonymous visitor",
      category: p.classification.category ?? null,
      priority: p.classification.priority ?? null,
      reason: p.reason,
      summary: p.summary,
      openedAt: t.events[0]?.at ?? null,
      updatedAt: t.events.at(-1)?.at ?? null,
    };
  }

  function ticketDetail(t: Ticket) {
    const l2 = [...t.packets].reverse().find((p) => p.to === "L2" && p.investigation);
    return {
      ...ticketSummary(t),
      ticket: t,
      specialistGaps: l2 ? specialistPacketGaps(l2) : null,
      categoryLabel: env.domain.routing.categories.find((c) => c.id === currentPacket(t).classification.category)?.label ?? null,
    };
  }

  function readReports() {
    const reports: { file: string; report: EvalReport }[] = [];
    for (const provider of ["openrouter", "offline"]) {
      const file = join(resultsDir, `report-${provider}.json`);
      if (!existsSync(file)) continue;
      const parsed = EvalReport.safeParse(JSON.parse(readFileSync(file, "utf8")));
      if (parsed.success) reports.push({ file: `evals/results/report-${provider}.json`, report: parsed.data });
    }
    return reports;
  }

  function readBaselines() {
    if (!existsSync(BASELINES_DIR)) return [];
    return readdirSync(BASELINES_DIR)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .flatMap((f) => {
        const b = Baseline.safeParse(JSON.parse(readFileSync(join(BASELINES_DIR, f), "utf8")));
        return b.success ? [b.data] : [];
      });
  }

  async function runOfflineEval() {
    const targets = loadTargets();
    const suites = [];
    for (const f of caseSetFiles()) suites.push(await runSuite(loadCaseSet(f), { provider: "offline", repeat: 1, targets, baselinesDir: BASELINES_DIR }));
    const report = buildReport(suites, targets);
    writeReport(report, resultsDir);
    return report;
  }

  async function route(method: string, path: string, body: () => Promise<unknown>): Promise<unknown> {
    if (method === "GET" && path === "/api/info")
      return {
        name: env.domain.info.name,
        description: env.domain.info.description,
        supportHours: env.domain.info.supportHours,
        provider: env.llm.name,
        model: env.llm.model,
        kbArticles: env.domain.kb.length,
        customers: env.domain.customers.map((c) => ({ id: c.id, name: c.name, company: c.company ?? null, plan: c.plan })),
        queues: [
          ...env.domain.routing.categories.map((c) => ({ queue: c.queue, label: c.queueLabel, level: "L1" })),
          ...(env.domain.routing.specialist ? [{ queue: env.domain.routing.specialist.queue, label: env.domain.routing.specialist.queueLabel, level: "L2" }] : []),
        ].filter((q, i, all) => all.findIndex((x) => x.queue === q.queue) === i),
      };

    if (method === "POST" && path === "/api/chat") {
      const parsed = ChatBody.safeParse(await body());
      if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
      const { conversationId, customerId, message } = parsed.data;
      if (customerId !== null && !env.domain.customers.some((c) => c.id === customerId)) throw new HttpError(400, "unknown test customer");
      // History lives on the server, keyed by customer too, so the browser cannot forge assistant turns.
      const key = `${customerId ?? "anonymous"}:${conversationId}`;
      const conv = conversations.get(key) ?? { customerId, history: [] };
      conversations.delete(key); // re-insert: Map order = least recently used first
      conversations.set(key, conv);
      while (conversations.size > MAX_CONVERSATIONS) conversations.delete(conversations.keys().next().value!);
      const turn = await env.pipeline.handle({ customerId, message, history: [...conv.history], conversationId });
      const at = new Date().toISOString();
      conv.history.push({ role: "customer", text: message, at }, { role: "assistant", text: turn.reply, at });
      conv.history.splice(0, Math.max(0, conv.history.length - MAX_HISTORY_TURNS));
      return { turn: chatView(turn) };
    }

    if (method === "GET" && path === "/api/tickets") return { tickets: env.tickets.tickets.map(ticketSummary).reverse() };

    const ticketMatch = /^\/api\/tickets\/(T-\d{1,10})$/.exec(path);
    if (method === "GET" && ticketMatch) {
      const t = env.tickets.get(ticketMatch[1]!);
      if (!t) throw new HttpError(404, "no such ticket");
      return ticketDetail(t);
    }

    const kbMatch = /^\/api\/kb\/(kb-\d{3})$/.exec(path);
    if (method === "GET" && kbMatch) {
      const a = env.domain.kb.find((x) => x.id === kbMatch[1]);
      if (!a) throw new HttpError(404, "no such article");
      return { id: a.id, title: a.title, body: a.body };
    }

    if (method === "GET" && path === "/api/activity")
      return {
        audit: env.audit.entries,
        // The token never leaves the server; the address is masked like everywhere else.
        mailbox: env.identity.outbox.map((m) => ({ to: m.to.replace(/^(.).*@/, "$1***@"), subject: m.subject, sentAt: m.sentAt })),
      };

    if (method === "GET" && path === "/api/eval") return { reports: readReports(), baselines: readBaselines(), running: evalRunning };

    if (method === "POST" && path === "/api/eval/run") {
      if (evalRunning) throw new HttpError(409, "an evaluation is already running");
      evalRunning = true;
      try {
        await runOfflineEval();
      } finally {
        evalRunning = false;
      }
      return { reports: readReports(), baselines: readBaselines(), running: false };
    }

    if (method === "POST" && path === "/api/reset") {
      env = createSupport({ llm: opts.llm, clock: opts.clock });
      conversations = new Map();
      return { ok: true };
    }

    throw new HttpError(404, "not found");
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(payload));
    };
    try {
      if (!opts.allowAnyHost && !LOOPBACK_HOST.test(req.headers.host ?? "")) throw new HttpError(421, "this demo only answers on localhost");
      const origin = req.headers.origin;
      if (method !== "GET" && origin && origin !== `http://${req.headers.host}`) throw new HttpError(403, "cross-origin request refused");
      if (!url.pathname.startsWith("/api/")) {
        const s = method === "GET" ? STATIC[url.pathname] : undefined;
        if (!s) throw new HttpError(404, "not found");
        res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": s.type, "Cache-Control": "no-cache" });
        res.end(readFileSync(join(WEB_DIR, s.file)));
        return;
      }
      if (method === "POST" && !(req.headers["content-type"] ?? "").startsWith("application/json"))
        throw new HttpError(415, "send application/json"); // also stops simple cross-site form posts
      send(200, await route(method, url.pathname, () => readJson(req)));
    } catch (err) {
      if (err instanceof HttpError) return send(err.status, { error: err.message });
      // Short message only: the stack and internals stay in the server log.
      console.error(err);
      send(500, { error: "the demo hit an internal error; see the server log" });
    }
  }

  return { handle, get env() { return env; } };
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, `body over ${MAX_BODY_BYTES} bytes`);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
  } catch {
    throw new HttpError(400, "body is not valid JSON");
  }
}
