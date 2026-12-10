import { loadDomain, type Domain } from "./domain/load.js";
import { KbIndex } from "./kb/search.js";
import { AuditLog } from "./adapters/audit.js";
import { TestEnvOrders } from "./adapters/orders.js";
import { TestEnvIdentity } from "./adapters/identity.js";
import { L0Agent } from "./l0/agent.js";
import type { LLMProvider } from "./llm/provider.js";
import { selectProvider } from "./llm/select.js";
import type { Clock } from "./adapters/env.js";
import { TestEnvTickets } from "./adapters/tickets.js";
import { L1Agent } from "./l1/agent.js";
import { SupportPipeline } from "./pipeline.js";

export * from "./contracts/index.js";
export { L0Agent } from "./l0/agent.js";
export { L1Agent } from "./l1/agent.js";
export { SupportPipeline, type SupportTurn, type SupportInput } from "./pipeline.js";

/** Wires the L0 pipeline against the test environment for one demo/eval session. */
export function createL0(opts: { domain?: Domain; llm?: LLMProvider; clock?: Clock } = {}) {
  const domain = opts.domain ?? loadDomain();
  const audit = new AuditLog(opts.clock);
  const orders = new TestEnvOrders(domain.orders);
  const identity = new TestEnvIdentity(domain.customers, opts.clock);
  const llm = opts.llm ?? selectProvider();
  const kb = new KbIndex(domain.kb);
  const agent = new L0Agent({ domain, kb, llm, orders, identity, audit, clock: opts.clock });
  return { agent, domain, audit, orders, identity, llm, kb };
}

/** Wires L0 → L1 (SPEC-2026-12-10-l1-routing-handoff) against the test environment. */
export function createSupport(opts: { domain?: Domain; llm?: LLMProvider; clock?: Clock } = {}) {
  const base = createL0(opts);
  const tickets = new TestEnvTickets(base.audit, opts.clock);
  const l1 = new L1Agent({ domain: base.domain, llm: base.llm, tickets, clock: opts.clock });
  const pipeline = new SupportPipeline(base.agent, l1, base.domain);
  return { ...base, l1, tickets, pipeline };
}
