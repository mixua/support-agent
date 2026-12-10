# app — support pipeline demo

L0 AI self-service and L1 frontline routing for a fictional standards & publications portal, against
a **test environment** (no real customers, orders, e-mail or ticket system). Specs:
`specs/2026-12-10-foundation-l0/spec.md`, `specs/2026-12-10-l1-routing-handoff/spec.md`.

A turn goes L0 → (if handed off) L1: one classification call picks a category from
`fixtures/<domain>/routing.json`, code maps it to a queue and a priority, and the test-env ticket
store opens one ticket per conversation with the L0 packet and the L1 packet (summary, category,
queue, priority, every step tried). The customer gets a templated reply with the ticket reference.

```bash
pnpm install
pnpm demo                                  # scripted L0 + L1 scenarios, offline stand-in model (no key)
pnpm demo --interactive --as cust-001      # chat as Jane Carter (omit --as for anonymous)
pnpm eval                                  # L0 eval set: accuracy, escalation, false escalations, cost → evals/results/
pnpm eval --cases evals/cases/l1.v1.json   # L1 set: routing, human request → person, tickets complete
pnpm eval --gate                           # + check targets (evals/targets.json) and the baseline (evals/baselines/)
pnpm eval --write-baseline                 # record this run as the baseline for its provider/model
OPENROUTER_API_KEY=… pnpm demo             # same, on a real model (LLM_MODEL to override)
pnpm test && pnpm typecheck                # hermetic, scripted fake model
```

| Path | What |
|---|---|
| `fixtures/<domain>/` | KB articles (`kb/kb-NNN.md`), `customers.json`, `orders.json`, `domain.json`. `DOMAIN=<folder>` swaps it. |
| `src/contracts/` | Turn result, **handoff packet** and **ticket** — the contract L1/L2 build on. |
| `src/llm/` | The single model seam: `scripted` (tests), `offline` (no key), `openrouter`. |
| `src/adapters/` | Test-env order system, identity provider (reset mailbox), audit log. |
| `src/l0/` | Pipeline: pre-checks → KB retrieval → one model call → tool or grounding gate → reply or handoff. |
| `src/l1/` | Frontline: classification call → routing table → queue + priority rules → L1 packet → ticket. |
| `src/pipeline.ts` | `createSupport()` wiring L0 → L1 (`src/index.ts`). |
| `src/adapters/tickets.ts` | Test-env ticket queues (one open ticket per conversation, audited). |
| `evals/` | Case sets `l0.v1.json` (L0 only) and `l1.v1.json` (L0 → L1), deterministic scorer, runner. |

Test customers: `cust-001` Jane Carter (orders ORD-1001..1003), `cust-002` Omar Haddad (ORD-1004,
enterprise), `cust-003` Lena Novak (ORD-1005).
