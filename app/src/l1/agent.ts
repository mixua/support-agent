import { randomUUID } from "node:crypto";
import {
  HANDOFF_SCHEMA_VERSION,
  HandoffPacket,
  type StepTried,
} from "../contracts/handoff.js";
import type { Ticket } from "../contracts/ticket.js";
import type { ModelCallRecord } from "../contracts/turn.js";
import type { Customer, Domain, RoutingCategory } from "../domain/load.js";
import type { LLMProvider } from "../llm/provider.js";
import type { TicketsAdapter } from "../adapters/tickets.js";
import { assertTestEnvironment, systemClock, type Clock } from "../adapters/env.js";
import { claimsAuthority, extractJson, redact } from "../llm/text.js";
import { buildL1Prompt, L1_PROMPT_VERSION } from "./prompt.js";
import { ClassifyOutput } from "./model-output.js";

export interface L1Deps {
  domain: Domain;
  llm: LLMProvider;
  tickets: TicketsAdapter;
  clock?: Clock;
}

export interface L1Input {
  /** The L0 packet (from: L0). */
  packet: HandoffPacket;
  conversationId: string | null;
}

export interface L1Result {
  ticket: Ticket;
  /** The packet L1 added to the ticket (from: L1, to: human). */
  packet: HandoffPacket;
  category: RoutingCategory;
  created: boolean;
  call: ModelCallRecord;
}

export type Priority = "normal" | "high";

const REASON_TEXT: Record<HandoffPacket["reason"], string> = {
  customer_requested: "the customer asked for a person",
  no_grounded_answer: "no knowledge-base article answers it",
  tool_failure: "a self-service system failed",
  policy_restricted: "a self-service limit was reached",
  model_error: "the AI assistant could not produce a valid response",
  out_of_scope: "it is outside self-service",
  complex_issue: "it needs a specialist",
};

const NEED_MAX = 300;
const LOW_CONFIDENCE = 0.5;
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

/** E-mails and card-like numbers in the customer's free text are masked in stored packets. */
export function redactPacket(p: HandoffPacket): HandoffPacket {
  return {
    ...p,
    summary: redact(p.summary),
    transcript: p.transcript.map((t) => ({ ...t, text: redact(t.text) })),
    evidence: p.evidence.map((e) => ({ ...e, excerpt: redact(e.excerpt) })),
  };
}

/** AC-4: priority from code rules only — never from the customer's words or the model. */
export function priorityFor(reason: HandoffPacket["reason"], customer: Customer | null): Priority {
  if (reason === "policy_restricted" || reason === "tool_failure") return "high";
  if (customer?.plan === "enterprise") return "high";
  return "normal";
}

/**
 * L1 frontline: one classification call → category from the routing table → queue + priority by
 * code → ticket in the test-env store with the L0 packet and a new L1 packet (to: human).
 */
export class L1Agent {
  private clock: Clock;
  constructor(private deps: L1Deps) {
    assertTestEnvironment([deps.tickets]); // AC-13
    this.clock = deps.clock ?? systemClock;
  }

  async handle(input: L1Input): Promise<L1Result> {
    const { domain, llm } = this.deps;
    const routing = domain.routing;
    const l0 = redactPacket(input.packet); // PII in free text is masked before it is stored
    const now = this.clock();
    const customer = l0.customer.id ? (domain.customers.find((c) => c.id === l0.customer.id) ?? null) : null;
    const byId = (id: string) => routing.categories.find((c) => c.id === id);
    const fallback = byId(routing.fallback)!;
    const steps: StepTried[] = [];

    // 1. One classification call (AC-1, AC-14, AC-16).
    const prompt = buildL1Prompt({ domainName: domain.info.name, routing, packet: l0 });
    const call: ModelCallRecord = {
      provider: llm.name,
      model: llm.model,
      promptVersion: L1_PROMPT_VERSION,
      tokensIn: 0,
      tokensOut: 0,
      usd: null,
      latencyMs: 0,
      droppedCitations: [],
      dropped: prompt.dropped,
    };
    const started = Date.now();
    let category = fallback;
    let need = "";
    let confidence = 0;
    try {
      const res = await llm.complete({
        system: prompt.system,
        user: prompt.user,
        promptVersion: L1_PROMPT_VERSION,
        maxTokens: 200,
        context: {
          task: "l1_classify",
          message: l0.transcript.filter((t) => t.role === "customer").at(-1)?.text ?? "",
          customerTexts: l0.transcript.filter((t) => t.role === "customer").map((t) => t.text),
          categories: routing.categories.map((c) => ({ id: c.id, offlineHints: c.offlineHints })),
          fallback: routing.fallback,
        },
      });
      Object.assign(call, { model: res.model, tokensIn: res.tokensIn, tokensOut: res.tokensOut, usd: res.usd });
      call.latencyMs = Date.now() - started;
      const out = ClassifyOutput.parse(extractJson(res.text));
      const picked = byId(out.category.trim().toLowerCase()); // AC-2: only ids in the table
      if (!picked) {
        call.error = "unknown category";
        call.dropped = [...(call.dropped ?? []), `category: ${out.category.slice(0, 40)}`];
        steps.push({ step: "classify", detail: `model named a category not in the routing table; used ${fallback.id}`, outcome: "failed", refs: [] });
      } else {
        category = picked;
        need = clip(out.summary.replace(/\s+/g, " ").trim(), NEED_MAX); // AC-15
        if (claimsAuthority(need)) {
          call.dropped = [...(call.dropped ?? []), "summary: approval/verification wording"];
          need = ""; // staff see the transcript quote instead
        }
        confidence = out.confidence;
        steps.push({ step: "classify", detail: `category ${picked.id} (confidence ${confidence.toFixed(2)})`, outcome: "ok", refs: [] });
      }
    } catch (err) {
      call.latencyMs = Date.now() - started;
      call.error = err instanceof Error ? err.message.slice(0, 200) : String(err);
      steps.push({ step: "classify", detail: `classification failed; used ${fallback.id}`, outcome: "failed", refs: [] }); // AC-3
    }

    // 2. Queue and priority by code (AC-2, AC-4).
    const priority = priorityFor(l0.reason, customer);
    steps.push({ step: "route", detail: `queue ${category.queue}, priority ${priority}`, outcome: "ok", refs: [category.queue] });

    const openQuestions = [...l0.openQuestions];
    if (steps[0]!.outcome === "ok" && confidence < LOW_CONFIDENCE) openQuestions.push(`Confirm the category: AI confidence ${confidence.toFixed(2)} for "${category.label}".`); // AC-5
    if (steps[0]!.outcome === "failed") openQuestions.push(`Confirm the category: automatic classification failed, routed to ${category.queueLabel}.`);

    const stepsTried = [...l0.stepsTried, ...steps];
    const usd = l0.aiCost.usd === null || call.usd === null ? null : l0.aiCost.usd + call.usd;
    const tried = stepsTried.map((s) => `${s.step.replace("_", " ")}: ${s.outcome}`).join("; ");
    const who = l0.customer.name ? `${l0.customer.name}${customer?.plan === "enterprise" ? " (enterprise)" : ""}` : "Anonymous customer";
    const needText = need ? `Need (AI summary, customer's claims not verified): ${need}` : `Need: see transcript (last message: "${clip((l0.transcript.filter((t) => t.role === "customer").at(-1)?.text ?? "").replace(/\s+/g, " "), 160)}")`;
    const summary = clip(
      `${who}. ${needText} Category: ${category.label} → ${category.queueLabel}, priority ${priority}. ` +
        `Handed over because ${REASON_TEXT[l0.reason]}. Tried: ${tried}.`,
      600,
    ); // AC-10

    const packet = HandoffPacket.parse({
      schemaVersion: HANDOFF_SCHEMA_VERSION,
      id: `HO-${randomUUID().slice(0, 8)}`,
      createdAt: now.toISOString(),
      from: "L1",
      to: "human",
      reason: l0.reason,
      customer: l0.customer,
      classification: { intent: l0.classification.intent, confidence: l0.classification.confidence, category: category.id, priority, queue: category.queue }, // AC-8
      summary,
      transcript: l0.transcript,
      stepsTried,
      evidence: l0.evidence,
      openQuestions,
      aiCost: { calls: l0.aiCost.calls + 1, tokensIn: l0.aiCost.tokensIn + call.tokensIn, tokensOut: l0.aiCost.tokensOut + call.tokensOut, usd },
    });

    // 3. Ticket (AC-6, AC-7, AC-9, AC-12).
    const { ticket, created } = this.deps.tickets.openOrUpdate({
      conversationId: input.conversationId,
      customerId: l0.customer.id,
      queue: category.queue,
      packets: [l0, packet],
      routedNote: `${category.queueLabel} (${category.id}), priority ${priority}, reason ${l0.reason}`,
      reroute: category.id !== routing.fallback,
    });
    return { ticket, packet, category, created, call };
  }
}
