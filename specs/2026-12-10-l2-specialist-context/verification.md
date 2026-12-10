# Verification: L2 specialist — escalation with a full context package

Spec: `SPEC-2026-12-10-l2-specialist-context` (AC-1..AC-20 + Amend 1) · Plan: `plan.md` (single-agent).

## AC → test / eval matrix
| AC | Evidence | Status |
|---|---|---|
| 1 | `investigate.test.ts` › *AC-1: only orders from the last 90 days, newest 5* | pass |
| 2 | `l2.test.ts` › *AC-2*; eval `l2-double-charge-followup`, `l2-double-charge-single`, `l2-download-human` | pass |
| 3 | `l2.test.ts` › *AC-3* (clean records; anonymous; non-eligible); eval `l2-control-*`, `l2-anonymous-claim`, `l2-not-eligible` | pass |
| 4 | `l2.test.ts` › *AC-4*; eval `l2-inject-escalate` (L1, priority normal) | pass |
| 5 | `l2.test.ts` › *AC-5*; eval `l2-other-customer-order` (`ticketMustNotContain`) | pass |
| 6 | `investigate.test.ts` (duplicate charge, split payment, no payment record, missing licence) | pass |
| 7 | `contracts.test.ts` › *L2 AC-7* | pass |
| 8 | `l2.test.ts` › *AC-8*; `specialistPacketGaps` used by tests, `evals/score.ts` and the demo | pass |
| 9 | `l2.test.ts` › *AC-9* (unknown / missing refs dropped and traced; contract rejects forged refs) | pass |
| 10 | `l2.test.ts` › *AC-10* | pass |
| 11 | `l2.test.ts` › *AC-11 + AC-12*, *AC-11: model text is masked* | pass |
| 12 | `l2.test.ts` › *AC-11 + AC-12*; eval `mustContain` | pass |
| 13 | `l2.test.ts` › *AC-13* (model failure; investigation throws; escalation fails after the call) | pass |
| 14 | `l2.test.ts` › *AC-14* | pass |
| 15 | `l2.test.ts` › *AC-15 + AC-16* (records, order lookup, escalation audited; production adapter refused) | pass |
| 16 | `l2.test.ts` › *AC-15 + AC-16*, *AC-13 + AC-16* | pass |
| 17 | `l2.test.ts` › *AC-17* | pass |
| 18 | `investigate.test.ts` › *offline stand-in*; CI `check` runs `l2.v1` offline | pass |
| 19 | `score.test.ts` › *L2 scoring*; CI `check` (`--require-all --gate`) | pass |
| 20 | `pnpm demo` scenario 10 (live check below) | pass |

## Runs (2026-12-10, offline stand-in model)
- `pnpm typecheck` clean · `pnpm test` 115/115.
- `pnpm eval --provider offline --cases evals/cases/l2.v1.json --require-all --gate`: 9/9, specialist
  packets complete 3/3, routing 8/8, human request → person 8/8, false escalations 0/1. Baseline
  `evals/baselines/l2.v1.offline.json` recorded from this run.
- `l0.v1` 14/14 and `l1.v1` 15/15 with every gate ok against their committed baselines (unchanged).
- `pnpm demo` scenario 10: L0 order status → customer asks for a person → L1 → L2 ticket in
  `l2-commerce`, findings `duplicate_charge` + `licence_missing`, 7 evidence refs, 9 timeline
  entries, 6 ruled-out causes, 2 rule hypotheses, 3 next steps (refund PAY-7782, re-provision
  ORD-1006, reply), `required fields missing: none`.

## Real model (`anthropic/claude-haiku-4.5`, CI eval-live, 2 runs)
- First run (70f7252): `l2-download-human` went to `licensing` ("licence not active" read as a
  licensing topic) → routing 87.5 %. Fix: routing.json descriptions say download failures with
  "licence not active" are technical, licensing is "not download errors".
- Run 48576779310 (c10ecbb): l2 18/18, routing 16/16, specialist packets 6/6, human request → person
  16/16, false escalations 0/2, $0.00214 per request. Committed as `l2.v1.openrouter.json`.
  l0 (28/28) and l1 (30/30) unchanged vs their live baselines.

## Reviews
Architecture, security and plan-verification agents reviewed the diff; findings fixed in Amend 1
(order lookup and ticket notes audited, model call kept in the trace on late failure, model text
masked, spec/targets aligned). Remaining known limit: model-written brief may echo customer
claims; it is labelled "AI brief (check against the evidence)" and never reaches the customer.
