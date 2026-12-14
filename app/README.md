# app — support pipeline demo

L0 AI self-service, L1 frontline routing and L2 specialist escalation for a fictional standards &
publications portal, against a **test environment** (no real customers, orders, payments, e-mail or
ticket system). Specs: `specs/2026-12-10-foundation-l0/spec.md`,
`specs/2026-12-10-l1-routing-handoff/spec.md`, `specs/2026-12-10-l2-specialist-context/spec.md`,
`specs/2026-12-10-eval-report/spec.md`, `specs/2026-12-10-demo-walkthrough/spec.md`.

A turn goes L0 → (if handed off) L1: one classification call picks a category from
`fixtures/<domain>/routing.json`, code maps it to a queue and a priority, and the test-env ticket
store opens one ticket per conversation with the L0 packet and the L1 packet (summary, category,
queue, priority, every step tried). The customer gets a templated reply with the ticket reference.

For a signed-in customer in a specialist-owned category (`routing.json → specialist`), L2 then reads
that customer's own order, payment, licence and system-log records (`fixtures/<domain>/records.json`).
Code rules look for anomalies (double charge, paid order without a licence). Only an anomaly
escalates: the ticket moves to the specialist queue with an L2 packet that carries evidence with
refs, a timeline, ruled-out causes, hypotheses, next steps, internal open questions and the AI cost
so far. One model call writes a brief and may add hypotheses grounded in the evidence.
`specialistPacketGaps()` checks the required fields.

```bash
pnpm install
pnpm web                                   # web demo at http://localhost:3000 (PORT, HOST to change; key optional)
pnpm demo                                  # scripted L0, L1 and L2 scenarios, offline stand-in model (no key)
pnpm demo --interactive --as cust-001      # chat as Jane Carter (omit --as for anonymous)
pnpm eval                                  # every case set (L0, L1, L2) → one report: evals/results/report-<provider>.{md,json,html}
pnpm eval --provider openrouter           # same on a real model (needs OPENROUTER_API_KEY; ~$0.013 a run)
pnpm eval --cases evals/cases/l1.v1.json   # one set only, per-case console output
pnpm eval --gate                           # + check targets (evals/targets.json) and the baselines (evals/baselines/)
pnpm eval --write-baseline                 # record this run as the baseline of each set for its provider/model
OPENROUTER_API_KEY=… pnpm demo             # same, on a real model (LLM_MODEL to override)
pnpm test && pnpm typecheck                # hermetic, scripted fake model
```

**Model cost.** Default real model `google/gemini-3.1-flash-lite` (~$0.00035 per request over the
eval sets; `anthropic/claude-haiku-4.5` was ~$0.0014). `LLM_MODEL` overrides it, `LLM_BUDGET_USD`
sets a hard cap on what one process (an eval run, a demo server) may spend, $1 when not set;
once reached, model calls fail before the network and requests hand over to L1. In CI the live eval is opt-in: Actions → *app* → *Run
workflow* (model, repeat, budget) or the `eval-live` label on a PR; one run, capped at $0.30.

| Path | What |
|---|---|
| `fixtures/<domain>/` | KB articles (`kb/kb-NNN.md`), `customers.json`, `orders.json`, `domain.json`. `DOMAIN=<folder>` swaps it. |
| `src/contracts/` | Turn result, **handoff packet** and **ticket** — the contract L1/L2 build on. |
| `src/llm/` | The single model seam: `scripted` (tests), `offline` (no key), `openrouter`. |
| `src/adapters/` | Test-env order system, identity provider (reset mailbox), audit log. |
| `src/l0/` | Pipeline: pre-checks → KB retrieval → one model call → tool or grounding gate → reply or handoff. |
| `src/l1/` | Frontline: classification call → routing table → queue + priority rules → L1 packet → ticket. |
| `src/l2/` | Specialist: investigation rules over records → findings, evidence, timeline, ruled out, next steps; brief call; `specialistPacketGaps`. |
| `src/adapters/records.ts` | Test-env payments ledger, licences and system log (read-only, one customer at a time, audited). |
| `src/pipeline.ts` | `createSupport()` wiring L0 → L1 → L2 (`src/index.ts`). |
| `src/adapters/tickets.ts` | Test-env ticket queues (one open ticket per conversation, audited). |
| `src/web/` · `web/` | Web demo: `node:http` JSON API over one test environment (`api.ts`), static page with chat, frontline queue, specialist case and evaluation views (`web/app.js`, no build). Role-separated: `POST /api/session` returns a token for a role (anonymous, customer, frontline, specialist), sent as `X-Demo-Session`; one table in `api.ts` decides who may call what (401 without a session, 403 otherwise) and the ticket views are projected per role. Spec `specs/2026-12-10-demo-roles/`. Spec `specs/2026-12-10-demo-walkthrough/`. The only `src/` module allowed to import `evals/` (to run the offline evaluation from the page). Answers only on localhost names (DNS-rebinding guard) unless `HOST` is set. |
| `evals/` | Case sets `l0.v1.json` (L0 only), `l1.v1.json` (L0 → L1), `l1-conversation.v1.json` (multi-turn L0 → L1: topic switch, bare request for a person) and `l2.v1.json` (L0 → L1 → L2), deterministic scorer, runner, report (`report.ts`, JSON schema `eval-report.v1` for the web UI). "Resolved without a person" counts answers and completed actions only; a clarifying question ("please sign in") is reported on its own. |

Test customers: `cust-001` Jane Carter (orders ORD-1001..1003), `cust-002` Omar Haddad (ORD-1004,
enterprise), `cust-003` Lena Novak (ORD-1005), `cust-004` Priya Shah (ORD-1006 charged twice and
without a licence — the L2 scenario; ORD-1007 clean).
