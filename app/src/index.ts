import { loadDomain, type Domain } from "./domain/load.js";
import { KbIndex } from "./kb/search.js";
import { AuditLog } from "./adapters/audit.js";
import { TestEnvOrders } from "./adapters/orders.js";
import { TestEnvIdentity } from "./adapters/identity.js";
import { L0Agent } from "./l0/agent.js";
import type { LLMProvider } from "./llm/provider.js";
import { selectProvider } from "./llm/select.js";
import type { Clock } from "./adapters/env.js";

export * from "./contracts/index.js";
export { L0Agent } from "./l0/agent.js";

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
