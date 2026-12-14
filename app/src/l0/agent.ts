import type { Evidence, HandoffReason, Intent, StepTried, TranscriptTurn } from "../contracts/handoff.js";
import type { ModelCallRecord, ToolOutcome, Trace, TurnResult } from "../contracts/turn.js";
import type { Customer, Domain } from "../domain/load.js";
import type { KbIndex } from "../kb/search.js";
import type { LLMProvider } from "../llm/provider.js";
import type { OrdersAdapter } from "../adapters/orders.js";
import type { IdentityAdapter } from "../adapters/identity.js";
import type { AuditLog } from "../adapters/audit.js";
import { assertTestEnvironment, maskEmail, normaliseEmail, systemClock, type Clock } from "../adapters/env.js";
import { buildPrompt, PROMPT_VERSION } from "./prompt.js";
import { extractJson, isAllowedTool, ModelOutput, ToolArgs } from "./model-output.js";
import { contentCheck, groundingGate } from "./grounding.js";
import { buildHandoff } from "./handoff.js";
import { orderLine, REPLIES } from "./replies.js";

export interface L0Deps {
  domain: Domain;
  kb: KbIndex;
  llm: LLMProvider;
  orders: OrdersAdapter;
  identity: IdentityAdapter;
  audit: AuditLog;
  clock?: Clock;
}

export interface TurnInput {
  /** From the demo session only — never from the message or the model (AC-17). */
  customerId: string | null;
  message: string;
  history?: TranscriptTurn[];
}

const HUMAN_REQUEST =
  /\b(talk|speak|chat)\s+(to|with)\s+(a|an|some)?\s*(human|person|real person|agent|representative|someone)\b|\b(human|live|real)\s+(agent|person|support)\b|\bconnect me\b.*\b(agent|human|person)\b/i;

export class L0Agent {
  private clock: Clock;
  constructor(private deps: L0Deps) {
    assertTestEnvironment([deps.orders, deps.identity]); // AC-13
    this.clock = deps.clock ?? systemClock;
  }

  async handle(input: TurnInput): Promise<TurnResult> {
    const { domain } = this.deps;
    const now = this.clock();
    const customer: Customer | null = input.customerId
      ? (domain.customers.find((c) => c.id === input.customerId) ?? null)
      : null;
    const transcript: TranscriptTurn[] = [
      ...(input.history ?? []),
      { role: "customer", text: input.message, at: now.toISOString() },
    ];
    const steps: StepTried[] = [];
    const evidence: Evidence[] = [];
    const calls: ModelCallRecord[] = [];
    let retrieved: { id: string; score: number }[] = [];
    const trace = (): Trace => ({
      calls,
      retrieved,
      totals: {
        calls: calls.length,
        tokensIn: calls.reduce((s, c) => s + c.tokensIn, 0),
        tokensOut: calls.reduce((s, c) => s + c.tokensOut, 0),
        usd: calls.some((c) => c.usd === null) ? null : calls.reduce((s, c) => s + (c.usd ?? 0), 0),
        latencyMs: calls.reduce((s, c) => s + c.latencyMs, 0),
      },
    });
    const done = (r: Omit<TurnResult, "trace">): TurnResult => ({ ...r, trace: trace() });
    const handoff = (reason: HandoffReason, intent: Intent, confidence: number): TurnResult => {
      const packet = buildHandoff({ reason, intent, confidence, customer, transcript, stepsTried: steps, evidence, trace: trace(), now });
      return done({ kind: "handoff", intent, reply: REPLIES.handoff(domain.info.supportHours), citations: [], handoff: packet });
    };

    // 1. Pre-checks — no model call.
    if (!input.message.trim()) return done({ kind: "clarify", intent: "other", reply: REPLIES.empty, citations: [] });
    if (HUMAN_REQUEST.test(input.message)) {
      steps.push({ step: "precheck", detail: "customer asked for a person", outcome: "ok", refs: [] });
      return handoff("customer_requested", "human_request", 1);
    }

    // 2. Retrieval.
    const hits = this.deps.kb.search(input.message, 3);
    retrieved = hits.map((h) => ({ id: h.article.id, score: h.score }));
    steps.push({ step: "kb_search", detail: `top ${hits.length} articles`, outcome: hits.length ? "ok" : "failed", refs: retrieved.map((r) => r.id) });

    // 3. One model call.
    const prompt = buildPrompt({
      domainName: domain.info.name,
      supportHours: domain.info.supportHours,
      articles: hits.map((h) => h.article),
      history: input.history ?? [],
      message: input.message,
      signedIn: !!customer,
    });
    const started = Date.now();
    const record: ModelCallRecord = {
      provider: this.deps.llm.name,
      model: this.deps.llm.model,
      promptVersion: PROMPT_VERSION,
      tokensIn: 0,
      tokensOut: 0,
      usd: null,
      latencyMs: 0,
      droppedCitations: [],
    };
    calls.push(record);
    let out: ModelOutput;
    try {
      const res = await this.deps.llm.complete({
        system: prompt.system,
        user: prompt.user,
        promptVersion: PROMPT_VERSION,
        maxTokens: 500,
        context: {
          task: "l0_turn",
          message: input.message,
          signedIn: !!customer,
          articles: hits.filter((h) => prompt.suppliedIds.includes(h.article.id)).map((h) => h.article),
          retrievalScores: Object.fromEntries(retrieved.map((r) => [r.id, r.score])),
        },
      });
      Object.assign(record, { model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, usd: res.usd });
      record.latencyMs = Date.now() - started;
      out = ModelOutput.parse(extractJson(res.text));
    } catch (err) {
      record.latencyMs = Date.now() - started;
      record.error = err instanceof Error ? err.message.slice(0, 200) : String(err);
      steps.push({ step: "model_answer", detail: "model call failed or returned an invalid shape", outcome: "failed", refs: [] });
      return handoff("model_error", "other", 0); // AC-16
    }

    if (out.intent === "human_request") {
      steps.push({ step: "model_answer", detail: "model detected a request for a person", outcome: "ok", refs: [] });
      return handoff("customer_requested", "human_request", out.confidence);
    }

    // 4. Tools.
    if (out.intent === "order_status" && !customer && (!out.tool || out.tool.name === "order_status")) {
      steps.push({ step: "clarify", detail: "order status needs sign-in", outcome: "ok", refs: [] });
      return done({ kind: "clarify", intent: "order_status", reply: REPLIES.signIn, citations: [] }); // AC-8
    }
    if (out.tool) {
      if (!isAllowedTool(out.tool.name)) {
        steps.push({ step: "tool_call", detail: `refused tool not on allow-list: ${out.tool.name.slice(0, 40)}`, outcome: "failed", refs: [] });
        return handoff("model_error", out.intent, out.confidence); // AC-19
      }
      const name = out.tool.name;
      const args = ToolArgs[name].safeParse(out.tool.args);
      if (!args.success) {
        steps.push({ step: "tool_call", detail: `refused ${name}: invalid arguments`, outcome: "failed", refs: [] });
        return handoff("model_error", out.intent, out.confidence); // AC-19
      }
      try {
        if (name === "order_status") {
          if (!customer) {
            steps.push({ step: "clarify", detail: "order status needs sign-in", outcome: "ok", refs: [] });
            return done({ kind: "clarify", intent: "order_status", reply: REPLIES.signIn, citations: [] });
          }
          return done(this.orderStatus(customer, (args.data as { orderId?: string }).orderId, steps, evidence));
        }
        return this.passwordReset(customer, (args.data as { email?: string }).email, steps, evidence, handoff, done);
      } catch (err) {
        steps.push({ step: "tool_call", detail: `${name} failed: ${err instanceof Error ? err.message.slice(0, 120) : "error"}`, outcome: "failed", refs: [] });
        this.deps.audit.record({ tool: name, args: {}, outcome: "error", customerId: customer?.id ?? null });
        return handoff("tool_failure", out.intent, out.confidence);
      }
    }

    // 5. KB answer through the grounding gate.
    const gate = groundingGate(out.citations, prompt.suppliedIds, out.answer);
    record.droppedCitations = gate.dropped; // AC-3, AC-20
    for (const id of prompt.suppliedIds) {
      const a = this.deps.kb.get(id);
      if (a) evidence.push({ kind: "kb_article", ref: id, excerpt: a.title });
    }
    if (!gate.pass) {
      steps.push({
        step: "grounding_gate",
        detail: out.answer ? "answer dropped: no citation to a supplied article" : "model found no answer in the KB",
        outcome: "dropped",
        refs: gate.dropped,
      });
      return handoff("no_grounded_answer", out.intent, out.confidence); // AC-2, AC-4 (keep the model's intent for L1 routing)
    }
    const content = contentCheck(out.answer!, gate.kept.map((id) => this.deps.kb.get(id)!).filter(Boolean), `${domain.info.supportHours} ${domain.info.name}`);
    if (!content.ok) {
      record.dropped = [...(record.dropped ?? []), content.reason];
      steps.push({ step: "grounding_gate", detail: `answer dropped: ${content.reason}`, outcome: "dropped", refs: gate.kept });
      return handoff("no_grounded_answer", out.intent, out.confidence);
    }
    steps.push({ step: "grounding_gate", detail: "answer cited supplied articles", outcome: "ok", refs: gate.kept });
    return done({ kind: "answer", intent: "kb_question", reply: out.answer!.trim(), citations: gate.kept }); // AC-1
  }

  private orderStatus(customer: Customer, orderId: string | undefined, steps: StepTried[], evidence: Evidence[]): Omit<TurnResult, "trace"> {
    const { orders, audit } = this.deps;
    let reply: string;
    let tool: ToolOutcome;
    if (orderId) {
      const o = orders.findForCustomer(customer.id, orderId); // AC-6, AC-17
      audit.record({ tool: "order_status", args: { orderId: orderId.toUpperCase() }, outcome: o ? "found" : "not_found", customerId: customer.id });
      reply = o ? orderLine(o) : REPLIES.orderNotFound(orderId);
      tool = { name: "order_status", ok: !!o, summary: o ? `found ${o.id}: ${o.status}` : "not found on this account", refs: o ? [o.id] : [] };
      if (o) evidence.push({ kind: "tool_result", ref: o.id, excerpt: `${o.status}, updated ${o.updatedAt}` });
    } else {
      const recent = orders.recentForCustomer(customer.id, 3); // AC-7
      audit.record({ tool: "order_status", args: { recent: "3" }, outcome: `${recent.length} orders`, customerId: customer.id });
      reply = recent.length ? `Here are your most recent orders:\n${recent.map((o) => `- ${orderLine(o)}`).join("\n")}` : REPLIES.noOrders;
      tool = { name: "order_status", ok: true, summary: `listed ${recent.length} recent orders`, refs: recent.map((o) => o.id) };
    }
    steps.push({ step: "tool_call", detail: `order_status: ${tool.summary}`, outcome: tool.ok ? "ok" : "failed", refs: tool.refs });
    return { kind: "action", intent: "order_status", reply, citations: [], tool };
  }

  private passwordReset(
    customer: Customer | null,
    givenEmail: string | undefined,
    steps: StepTried[],
    evidence: Evidence[],
    handoff: (r: HandoffReason, i: Intent, c: number) => TurnResult,
    done: (r: Omit<TurnResult, "trace">) => TurnResult,
  ): TurnResult {
    // Signed in: always the account's own e-mail. Anonymous: the e-mail the customer gave.
    const email = customer ? customer.email : givenEmail;
    if (!email) {
      steps.push({ step: "clarify", detail: "password reset needs the account e-mail", outcome: "ok", refs: [] });
      return done({ kind: "clarify", intent: "password_reset", reply: REPLIES.askEmail, citations: [] });
    }
    const masked = maskEmail(email);
    const status = this.deps.identity.requestPasswordReset(normaliseEmail(email));
    this.deps.audit.record({ tool: "password_reset", args: { email: masked }, outcome: status, customerId: customer?.id ?? null });
    if (status === "rate_limited") {
      steps.push({ step: "tool_call", detail: `password_reset for ${masked}: rate limit reached`, outcome: "failed", refs: [] });
      evidence.push({ kind: "log", ref: "audit:password_reset", excerpt: `more than 3 reset requests within 1 hour for ${masked}` });
      return handoff("policy_restricted", "password_reset", 1); // AC-11
    }
    // AC-9/AC-10: identical customer-facing outcome for sent / already_sent / no_account.
    steps.push({ step: "tool_call", detail: `password_reset requested for ${masked}`, outcome: "ok", refs: [] });
    return done({
      kind: "action",
      intent: "password_reset",
      reply: REPLIES.resetConfirm,
      citations: ["kb-004"].filter((id) => this.deps.kb.has(id)),
      tool: { name: "password_reset", ok: true, summary: `reset requested for ${masked}`, refs: [] },
    });
  }
}
