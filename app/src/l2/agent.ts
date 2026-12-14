import { randomUUID } from "node:crypto";
import { HANDOFF_SCHEMA_VERSION, HandoffPacket, type Investigation, type StepTried } from "../contracts/handoff.js";
import type { Ticket } from "../contracts/ticket.js";
import type { ModelCallRecord } from "../contracts/turn.js";
import type { Domain } from "../domain/load.js";
import type { LLMProvider } from "../llm/provider.js";
import type { OrdersAdapter } from "../adapters/orders.js";
import type { RecordsAdapter } from "../adapters/records.js";
import type { TicketsAdapter } from "../adapters/tickets.js";
import type { AuditLog } from "../adapters/audit.js";
import { assertTestEnvironment, systemClock, type Clock } from "../adapters/env.js";
import { claimsAuthority, extractJson, redact } from "../llm/text.js";
import { investigate, ordersInScope, SYSTEMS_CHECKED, type InvestigationResult } from "./investigate.js";
import { buildL2Prompt, L2_PROMPT_VERSION } from "./prompt.js";
import { BriefOutput } from "./model-output.js";

export interface L2Deps {
  domain: Domain;
  llm: LLMProvider;
  orders: OrdersAdapter;
  records: RecordsAdapter;
  tickets: TicketsAdapter;
  audit: AuditLog;
  clock?: Clock;
}

export interface L2Input {
  ticket: Ticket;
  /** The L1 packet (from: L1, to: human) that was just added to the ticket. */
  packet: HandoffPacket;
}

export type L2Result =
  | { escalated: false; why: "disabled" | "not_eligible" | "anonymous" | "already_l2" | "no_finding" | "failed"; ordersChecked: string[]; call?: ModelCallRecord }
  | { escalated: true; ticket: Ticket; packet: HandoffPacket; call: ModelCallRecord; queueLabel: string };

const BRIEF_MAX = 600;
const MAX_AI_HYPOTHESES = 3;
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

/**
 * L2 specialist escalation (SPEC-2026-12-10-l2-specialist-context). The decision to escalate is
 * code over the customer's own records (AC-1..AC-6); the one model call only writes a brief and may
 * add hypotheses grounded in the evidence (AC-9, AC-11). Actions and questions come from code (AC-10).
 */
export class L2Agent {
  private clock: Clock;
  /** Reference date of the order window: the injected clock, else the fixtures' `asOf`, else now. */
  private scopeNow: Clock;
  constructor(private deps: L2Deps) {
    assertTestEnvironment([deps.orders, deps.records, deps.tickets]); // AC-15
    this.clock = deps.clock ?? systemClock;
    const asOf = deps.domain.info.asOf;
    this.scopeNow = deps.clock ?? (asOf ? () => new Date(asOf) : systemClock);
  }

  /** Never loses the L1 ticket: a failure is noted on it and the case stays at L1 (AC-13). */
  async handle(input: L2Input): Promise<L2Result> {
    const paid: { call?: ModelCallRecord } = {};
    try {
      return await this.run(input, paid);
    } catch (err) {
      this.deps.tickets.note(input.ticket.id, "ai:L2", `L2 investigation failed: ${err instanceof Error ? err.message.slice(0, 160) : "error"}; stays with ${input.ticket.queue}.`);
      // A model call already made stays in the trace even when a later step fails (AC-16).
      return { escalated: false, why: "failed", ordersChecked: [], call: paid.call };
    }
  }

  private async run(input: L2Input, paid: { call?: ModelCallRecord }): Promise<L2Result> {
    const { domain } = this.deps;
    const cfg = domain.routing.specialist;
    const l1 = input.packet;
    if (!cfg) return { escalated: false, why: "disabled", ordersChecked: [] };
    if (input.ticket.level === "L2") return { escalated: false, why: "already_l2", ordersChecked: [] }; // AC-17
    if (!l1.classification.category || !cfg.categories.includes(l1.classification.category)) return { escalated: false, why: "not_eligible", ordersChecked: [] };
    const customerId = l1.customer.id;
    if (!customerId) return { escalated: false, why: "anonymous", ordersChecked: [] }; // AC-3

    // 1. Investigation over this customer's records only (AC-1, AC-5, AC-6).
    const now = this.clock();
    const orders = ordersInScope(this.deps.orders.recentForCustomer(customerId, 20), this.scopeNow());
    this.deps.audit.record({ tool: "order_lookup", args: { recent: "20", inScope: orders.map((o) => o.id).join(",") }, outcome: `${orders.length} orders in scope`, customerId }); // AC-15
    const rec = this.deps.records.forCustomer(customerId, orders.map((o) => o.id));
    const inv = investigate(orders, rec, l1.transcript);
    if (!inv.findings.length) {
      this.deps.tickets.note(input.ticket.id, "ai:L2", `L2 pre-check: no anomaly in ${SYSTEMS_CHECKED.join(", ")} for ${inv.ordersChecked.length} order(s) (${inv.ordersChecked.join(", ") || "none"}); stays with ${input.ticket.queue}.`);
      return { escalated: false, why: "no_finding", ordersChecked: inv.ordersChecked };
    }

    const evidence = [...l1.evidence.filter((e) => !inv.evidence.some((x) => x.ref === e.ref)), ...inv.evidence];
    const steps: StepTried[] = [
      { step: "investigate", detail: `checked ${inv.ordersChecked.length} order(s) in ${SYSTEMS_CHECKED.join(", ")}: ${inv.findings.map((f) => f.kind).join(", ")}`, outcome: "ok", refs: inv.findings.flatMap((f) => f.refs).filter((r, i, a) => a.indexOf(r) === i) },
    ];

    // 2. One model call: brief + extra hypotheses, grounded by evidence refs (AC-9, AC-11, AC-16).
    const { call, brief, aiHypotheses } = await this.brief(l1, inv, evidence, steps);
    paid.call = call;

    // 3. Packet (AC-7, AC-8) and escalation (AC-2).
    const priority = "high" as const; // AC-4: code rule, never from text
    const investigation: Investigation = {
      scope: { ordersChecked: inv.ordersChecked, systems: SYSTEMS_CHECKED },
      findings: inv.findings,
      timeline: inv.timeline,
      ruledOut: inv.ruledOut,
      hypotheses: [...inv.hypotheses, ...aiHypotheses],
      nextSteps: inv.nextSteps,
      brief: brief ? `AI brief (check against the evidence): ${brief}` : null,
    };
    steps.push({ step: "escalate", detail: `to ${cfg.queueLabel}, priority ${priority}`, outcome: "ok", refs: [cfg.queue] });
    const stepsTried = [...l1.stepsTried, ...steps];
    const customer = domain.customers.find((c) => c.id === customerId);
    const who = `${l1.customer.name ?? "Customer"}${customer?.plan && customer.plan !== "none" ? ` (${customer.plan})` : ""}`;
    const lastMsg = (l1.transcript.filter((t) => t.role === "customer").at(-1)?.text ?? "").replace(/\s+/g, " ");
    const summary = clip(
      `${who}. Escalated to ${cfg.queueLabel}: ${inv.findings.map((f) => f.title).join("; ")}. ` +
        `Customer wrote: "${clip(lastMsg, 140)}". ` +
        `Already done: L0 ${l1.stepsTried.filter((s) => !["classify", "route"].includes(s.step)).map((s) => s.step.replace("_", " ")).join(", ") || "nothing"}; L1 classified as ${l1.classification.category}; ` +
        `L2 checked ${inv.ordersChecked.length} order(s). First step: ${inv.nextSteps[0]!.text}`,
      600,
    );
    const usd = l1.aiCost.usd === null || call.usd === null ? null : l1.aiCost.usd + call.usd;
    const packet = HandoffPacket.parse({
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      id: `HO-${randomUUID().slice(0, 8)}`,
      createdAt: now.toISOString(),
      from: "L1",
      to: "L2",
      reason: "complex_issue",
      customer: l1.customer,
      classification: { ...l1.classification, priority, queue: cfg.queue },
      summary,
      transcript: l1.transcript,
      stepsTried,
      evidence,
      openQuestions: [...l1.openQuestions, ...inv.openQuestions],
      aiCost: { calls: l1.aiCost.calls + 1, tokensIn: l1.aiCost.tokensIn + call.tokensIn, tokensOut: l1.aiCost.tokensOut + call.tokensOut, usd },
      investigation,
    });
    const ticket = this.deps.tickets.escalate({
      ticketId: input.ticket.id,
      queue: cfg.queue,
      packet,
      note: `${cfg.queueLabel}: ${inv.findings.map((f) => f.kind).join(", ")} (from ${input.ticket.queue})`,
    });
    return { escalated: true, ticket, packet, call, queueLabel: cfg.queueLabel };
  }

  private async brief(l1: HandoffPacket, inv: InvestigationResult, evidence: HandoffPacket["evidence"], steps: StepTried[]) {
    const { llm } = this.deps;
    const prompt = buildL2Prompt({ packet: l1, inv, evidence });
    const call: ModelCallRecord = {
      provider: llm.name,
      model: llm.model,
      promptVersion: L2_PROMPT_VERSION,
      tokensIn: 0,
      tokensOut: 0,
      usd: null,
      latencyMs: 0,
      droppedCitations: [],
      dropped: [...prompt.dropped],
    };
    const known = new Set(evidence.map((e) => e.ref));
    const started = Date.now();
    let brief = "";
    const aiHypotheses: Investigation["hypotheses"] = [];
    try {
      const res = await llm.complete({
        system: prompt.system,
        user: prompt.user,
        promptVersion: L2_PROMPT_VERSION,
        maxTokens: 600,
        context: {
          task: "l2_brief",
          message: l1.transcript.filter((t) => t.role === "customer").at(-1)?.text ?? "",
          findings: inv.findings.map((f) => f.title),
          hypotheses: inv.hypotheses.map((h) => h.text),
        },
      });
      Object.assign(call, { model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, usd: res.usd });
      call.latencyMs = Date.now() - started;
      const out = BriefOutput.parse(extractJson(res.text));
      // Model text is untrusted too: masked like customer text, clipped, labelled (AC-11).
      brief = clip(redact(out.brief.replace(/\s+/g, " ").trim()), BRIEF_MAX);
      if (claimsAuthority(brief)) {
        call.dropped!.push("brief: approval/verification wording");
        brief = "";
      }
      const seen = new Set(inv.hypotheses.map((h) => h.text.toLowerCase()));
      for (const h of out.hypotheses) {
        const refs = [...new Set(h.refs.map((r) => r.trim().toUpperCase()))];
        const text = clip(redact(h.text.replace(/\s+/g, " ").trim()), 300);
        if (claimsAuthority(text)) {
          call.dropped!.push(`hypothesis with approval/verification wording: ${clip(text, 60)}`);
          continue;
        }
        if (!refs.length || refs.some((r) => !known.has(r))) {
          call.dropped!.push(`hypothesis without known refs: ${clip(text, 60)} [${refs.join(", ").slice(0, 60)}]`);
          continue;
        }
        if (seen.has(text.toLowerCase()) || aiHypotheses.length >= MAX_AI_HYPOTHESES) continue;
        seen.add(text.toLowerCase());
        aiHypotheses.push({ text, refs, likelihood: h.likelihood, by: "ai" });
      }
      steps.push({ step: "model_answer", detail: `L2 brief written${aiHypotheses.length ? `, ${aiHypotheses.length} AI hypothesis(es) kept` : ""}${call.dropped!.length ? `, ${call.dropped!.length} item(s) dropped` : ""}`, outcome: "ok", refs: [] });
    } catch (err) {
      // AC-13: the case still escalates, with the rule hypotheses and no brief.
      call.latencyMs = Date.now() - started;
      call.error = err instanceof Error ? err.message.slice(0, 200) : String(err);
      brief = "";
      steps.push({ step: "investigate", detail: "AI brief failed; rule-based hypotheses only", outcome: "failed", refs: [] });
    }
    return { call, brief, aiHypotheses };
  }
}
