# app — support pipeline demo

L0 AI self-service for a fictional standards & publications portal, against a **test environment**
(no real customers, orders or e-mail). Spec: `specs/2026-12-10-foundation-l0/spec.md`.

```bash
pnpm install
pnpm demo                                  # scripted scenarios, offline stand-in model (no key)
pnpm demo --interactive --as cust-001      # chat as Jane Carter (omit --as for anonymous)
pnpm eval                                  # L0 eval set: accuracy, escalation, false escalations, cost → evals/results/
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
| `evals/` | Case set `l0.v1.json`, deterministic scorer, runner. |

Test customers: `cust-001` Jane Carter (orders ORD-1001..1003), `cust-002` Omar Haddad (ORD-1004,
enterprise), `cust-003` Lena Novak (ORD-1005).
