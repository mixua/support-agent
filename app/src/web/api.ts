/**
 * Web demo API (SPEC-2026-12-10-demo-walkthrough): one test environment per server process, wrapped
 * in a small JSON API and the static front end in `app/web/`. No framework, no new dependency.
 */
import { randomBytes } from "node:crypto";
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
import type { OutboxMail } from "../adapters/identity.js";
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
  message: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
}).strict(); // a customerId in the body is refused: identity comes from the session

const ROLES = ["anonymous", "customer", "frontline", "specialist"] as const;
type Role = (typeof ROLES)[number];
const SessionBody = z.object({ role: z.enum(ROLES), customerId: z.string().max(64).nullish() }).strict();
type Session = { role: Role; customerId: string | null; mails: OutboxMail[] };
export const MAX_SESSIONS = 200;

const ROLE_NAME: Record<Role, string> = { anonymous: "Anonymous visitor", customer: "Customer", frontline: "Frontline agent", specialist: "Specialist" };
/** What the role bar and the Safety matrix say; the one source for both. */
const ROLE_TEXT: Record<Role, { label: string; sees: string; hides: string }> = {
  anonymous: { label: ROLE_NAME.anonymous, sees: "knowledge-base answers, password reset", hides: "any orders or requests — sign in first" },
  customer: { label: ROLE_NAME.customer, sees: "own chat, own orders, status of own requests", hides: "staff notes, other customers" },
  frontline: { label: ROLE_NAME.frontline, sees: "the ticket queue, AI summary, steps already tried, conversation", hides: "payment and system records, the specialist's case package" },
  specialist: { label: ROLE_NAME.specialist, sees: "escalated cases with payments, licences, logs, timeline and evidence", hides: "tickets that were not escalated" },
};
/** Deny by default: a route without an entry here is unreachable, and every entry names its roles. */
const ACCESS: Record<string, { thing: string; roles: Role[] }> = {
  chat: { thing: "the customer chat", roles: ["anonymous", "customer"] },
  kb: { thing: "knowledge-base articles", roles: ["anonymous", "customer"] },
  my: { thing: "customer orders and requests", roles: ["customer"] },
  activity: { thing: "the demo activity log", roles: ["anonymous", "customer"] },
  tickets: { thing: "the ticket queue", roles: ["frontline", "specialist"] },
  queue: { thing: "the frontline queue", roles: ["frontline"] },
  case: { thing: "the specialist case", roles: ["specialist"] },
  about: { thing: "this demo", roles: [...ROLES] },
};
/** Audit entries a customer may see; staff-side record checks and ticket notes stay out. */
const CUSTOMER_AUDIT = new Set(["order_status", "password_reset", "ticket_open"]);
/** The three role-bound tabs and the access entry that opens each. */
const VIEW_KEY: Record<string, string> = { chat: "chat", queue: "queue", specialist: "case" };
/** Safety-page matrix, in ROLES order. Each cell is true of the routes and projections below. */
const WHO_SEES_WHAT = [
  ["Own chat and knowledge-base answers", "✓", "✓", "—", "—"],
  ["Own orders and request status", "—", "✓", "—", "—"],
  ["Ticket queue with summary and steps tried", "—", "—", "✓", "escalated only"],
  ["Other customers' orders", "—", "—", "only as quoted in a ticket", "only inside an escalated case"],
  ["Payment, licence and log records", "—", "—", "—", "only inside an escalated case"],
  ["Specialist case package", "—", "—", "—", "✓"],
].map(([what, ...cells]) => ({ what: what!, cells: cells as string[] }));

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
  const sessions = new Map<string, Session>();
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

  /** Frontline view of a ticket: built from an L1 → person packet only (the one before the escalation), field by field.
   *  Nothing from the L2 package (investigation, L2 packet summary/evidence/priority, L2 event notes) is read. */
  const lastL1 = (packets: Ticket["packets"]) => [...packets].reverse().find((p) => p.from === "L1" && p.to === "human");
  const l1Packet = (t: Ticket) => {
    const cut = t.packets.findIndex((p) => p.to === "L2");
    return lastL1(cut < 0 ? t.packets : t.packets.slice(0, cut)) ?? t.packets[0]!;
  };

  function frontlineSummary(t: Ticket) {
    const p = l1Packet(t);
    return {
      id: t.id,
      status: t.status,
      withSpecialist: t.level === "L2",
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

  function frontlineDetail(t: Ticket) {
    const p = l1Packet(t);
    return {
      ...frontlineSummary(t),
      categoryLabel: env.domain.routing.categories.find((c) => c.id === p.classification.category)?.label ?? null,
      l1Queue: p.classification.queue ?? null,
      customerInfo: { name: p.customer.name, emailMasked: p.customer.emailMasked, signedIn: p.customer.signedIn },
      stepsTried: p.stepsTried.map((s) => ({ step: s.step, detail: s.detail, outcome: s.outcome, refs: s.refs })),
      evidence: p.evidence.map((e) => ({ kind: e.kind, ref: e.ref, excerpt: e.excerpt })),
      openQuestions: [...p.openQuestions],
      transcript: (lastL1(t.packets) ?? p).transcript.map((x) => ({ role: x.role, text: x.text, at: x.at })),
      aiCost: { ...p.aiCost },
      // L2 notes can name findings: the escalation keeps a generic line, other L2 notes are dropped.
      events: t.events
        .filter((e) => !(e.actor === "ai:L2" && e.action !== "escalated"))
        .map((e) => ({ at: e.at, actor: e.actor, action: e.action, note: e.actor === "ai:L2" ? `moved to ${queueLabel(t.queue)}` : e.note })),
    };
  }

  /** The customer's own orders and requests: status words only, no priority, summary, packets or notes. */
  function myView(customerId: string) {
    return {
      orders: env.domain.orders
        .filter((o) => o.customerId === customerId)
        .sort((a, b) => b.placedAt.localeCompare(a.placedAt))
        .map((o) => ({ id: o.id, items: o.items.map((i) => `${i.qty} × ${i.title}`).join("; "), status: o.status, updatedAt: o.updatedAt })),
      requests: env.tickets.tickets
        .filter((t) => t.packets[0]!.customer.id === customerId)
        .map((t) => ({
          id: t.id,
          status: t.status === "resolved" ? "Resolved" : t.level === "L2" ? "With a specialist" : `With our ${queueLabel(t.queue)}`,
          openedAt: t.events[0]?.at ?? null,
          updatedAt: t.events.at(-1)?.at ?? null,
        })),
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

  function openSession(role: Role, customerId: string | null) {
    const token = randomBytes(16).toString("hex");
    sessions.set(token, { role, customerId, mails: [] });
    while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
    const name = customerId ? env.domain.customers.find((c) => c.id === customerId)!.name : null;
    const d = ROLE_TEXT[role];
    const views = Object.fromEntries(Object.entries(VIEW_KEY).map(([v, k]) => [v, ACCESS[k]!.roles.includes(role)]));
    return { token, role, roleName: ROLE_NAME[role], customerId, label: name ? `${name} · ${d.label}` : d.label, sees: d.sees, hides: d.hides, views };
  }

  const ticketsFor = (s: Session): Ticket[] =>
    s.role === "specialist" ? env.tickets.tickets.filter((t) => t.level === "L2") : env.tickets.tickets;

  type Ctx = { s: Session; m: RegExpExecArray; body: () => Promise<unknown> };
  /** [method, path, access key | null for public, handler]. The one place that decides who may call what. */
  const ROUTES: [string, RegExp, string | ((m: RegExpExecArray) => string) | null, (c: Ctx) => unknown | Promise<unknown>][] = [
    ["GET", /^\/api\/info$/, null, () => ({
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
      access: { roles: ROLES.map((r) => ({ role: r, label: ROLE_TEXT[r].label })), rows: WHO_SEES_WHAT },
    })],

    ["POST", /^\/api\/session$/, null, async ({ body }) => {
      const p = SessionBody.safeParse(await body());
      if (!p.success) throw new HttpError(400, p.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
      const { role, customerId = null } = p.data;
      if (role === "customer" ? !env.domain.customers.some((c) => c.id === customerId) : customerId !== null)
        throw new HttpError(400, role === "customer" ? "a customer session needs a known customerId" : "only a customer session has a customerId");
      return openSession(role, customerId);
    }],

    ["GET", /^\/api\/view\/(chat|queue|specialist)$/, (m) => VIEW_KEY[m[1]!]!, () => ({ ok: true })],

    ["POST", /^\/api\/chat$/, "chat", async ({ s, body }) => {
      const parsed = ChatBody.safeParse(await body());
      if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
      const { conversationId, message } = parsed.data;
      const customerId = s.customerId; // identity comes from the session only
      // History lives on the server, keyed by customer too, so the browser cannot forge assistant turns.
      const key = `${customerId ?? "anonymous"}:${conversationId}`;
      const conv = conversations.get(key) ?? { customerId, history: [] };
      conversations.delete(key); // re-insert: Map order = least recently used first
      conversations.set(key, conv);
      while (conversations.size > MAX_CONVERSATIONS) conversations.delete(conversations.keys().next().value!);
      const mailsBefore = env.identity.outbox.length;
      const turn = await env.pipeline.handle({ customerId, message, history: [...conv.history], conversationId });
      s.mails.push(...env.identity.outbox.slice(mailsBefore));
      const at = new Date().toISOString();
      conv.history.push({ role: "customer", text: message, at }, { role: "assistant", text: turn.reply, at });
      conv.history.splice(0, Math.max(0, conv.history.length - MAX_HISTORY_TURNS));
      return { turn: chatView(turn) };
    }],

    ["GET", /^\/api\/my$/, "my", ({ s }) => myView(s.customerId!)],

    ["GET", /^\/api\/tickets$/, "tickets", ({ s }) => ({
      tickets: ticketsFor(s).map((t) => (s.role === "specialist" ? ticketSummary(t) : frontlineSummary(t))).reverse(),
    })],

    ["GET", /^\/api\/tickets\/(T-\d{1,10})$/, "tickets", ({ s, m }) => {
      const t = env.tickets.get(m[1]!);
      if (!t) throw new HttpError(404, "no such ticket");
      if (s.role === "specialist") {
        if (t.level !== "L2") throw new HttpError(404, "not in your queue");
        return ticketDetail(t);
      }
      return frontlineDetail(t);
    }],

    ["GET", /^\/api\/kb\/(kb-\d{3})$/, "kb", ({ m }) => {
      const a = env.domain.kb.find((x) => x.id === m[1]);
      if (!a) throw new HttpError(404, "no such article");
      return { id: a.id, title: a.title, body: a.body };
    }],

    // Test-environment audit, scoped to the caller. The token never leaves the server; addresses are masked.
    ["GET", /^\/api\/activity$/, "activity", ({ s }) => {
      const email = s.customerId ? env.domain.customers.find((c) => c.id === s.customerId)?.email : undefined;
      const mails = s.customerId ? env.identity.outbox.filter((m) => m.to === email) : s.mails.filter((m) => env.identity.outbox.includes(m));
      return {
        audit: env.audit.entries.filter((e) => e.customerId === s.customerId && CUSTOMER_AUDIT.has(e.tool)),
        mailbox: mails.map((m) => ({ to: m.to.replace(/^(.).*@/, "$1***@"), subject: m.subject, sentAt: m.sentAt })),
      };
    }],

    ["GET", /^\/api\/eval$/, "about", () => ({ reports: readReports(), baselines: readBaselines(), running: evalRunning })],

    ["POST", /^\/api\/eval\/run$/, "about", async () => {
      if (evalRunning) throw new HttpError(409, "an evaluation is already running");
      evalRunning = true;
      try {
        await runOfflineEval();
      } finally {
        evalRunning = false;
      }
      return { reports: readReports(), baselines: readBaselines(), running: false };
    }],

    ["POST", /^\/api\/reset$/, "about", () => {
      env = createSupport({ llm: opts.llm, clock: opts.clock });
      conversations = new Map(); // sessions survive a reset
      return { ok: true };
    }],
  ];

  async function route(method: string, path: string, token: string | undefined, body: () => Promise<unknown>): Promise<unknown> {
    for (const [m, re, access, fn] of ROUTES) {
      const match = m === method ? re.exec(path) : null;
      if (!match) continue;
      let s: Session | undefined;
      if (access !== null) {
        s = token ? sessions.get(token) : undefined;
        if (!s) throw new HttpError(401, "no valid session: pick a role first");
        const rule = ACCESS[typeof access === "string" ? access : access(match)]!;
        if (!rule.roles.includes(s.role)) throw new HttpError(403, `${ROLE_NAME[s.role]} can't see ${rule.thing}`);
      }
      return fn({ s: s!, m: match, body });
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
      const token = req.headers["x-demo-session"];
      send(200, await route(method, url.pathname, typeof token === "string" ? token : undefined, () => readJson(req)));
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
