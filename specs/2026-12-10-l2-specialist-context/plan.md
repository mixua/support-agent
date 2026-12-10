# Implementation Plan: L2 specialist — escalation with a full context package

Source: `specs/2026-12-10-l2-specialist-context/spec.md` (approved, AC-1..AC-20).

## Overview
After L1 opens a ticket, a code-only investigation reads the customer's own order, payment and
licence records. An anomaly escalates the ticket to the specialist queue with an L2 packet built by
code (evidence, timeline, ruled-out causes, rule hypotheses, next steps) plus one model call for a
brief and grounded extra hypotheses.

## Execution mode
single-agent (one pass) — the change is small, the contract, adapter, L2 module and pipeline are
tightly coupled, and parallel agents would collide on `contracts/` and `pipeline.ts`. Independent
review (architecture, security, plan verification) runs as separate agents afterwards.

## Requirements (verified)
- R-escalation: AC-1..AC-6 · R-packet: AC-7..AC-11 · R-safety/ops: AC-12..AC-18 · R-eval/demo: AC-19, AC-20

## Open questions & recommendations
- Q1 Which categories does the specialist team own? → default `billing`, `technical`, `orders`.
- Rec1 Next steps from code, not the model — keeps "never ask the customer" provable (AC-10).

## Affected modules & contracts
- `src/contracts/handoff.ts` — `investigation` block, new step/evidence kinds, L2 refinement.
- `src/domain/load.ts`, `fixtures/standards-portal/{routing,records,orders,customers}.json` — specialist config, records, cust-004 scenario data.
- `src/adapters/records.ts` (new), `src/adapters/tickets.ts` — read-only records, `escalate` / `note`.
- `src/l2/` (new) — `investigate.ts`, `required.ts`, `prompt.ts`, `model-output.ts`, `agent.ts`, `replies.ts`.
- `src/llm/provider.ts`, `offline.ts` — `l2_brief` task.
- `src/pipeline.ts`, `src/index.ts` — L0 → L1 → L2 wiring.
- `evals/score.ts`, `evals/run.ts`, `evals/cases/l2.v1.json`, `evals/targets.json`, baselines.
- `src/cli/demo.ts`, `.github/workflows/app.yml`, `app/README.md`.

## DAG
| Task | Depends-on | ACs | Named tests |
|---|---|---|---|
| T1 contract + fixtures + loader | none | AC-6, AC-7 | `contracts.test.ts` › *L2 packet needs investigation*; `domain.test.ts` |
| T2 records adapter + tickets escalate | T1 | AC-15, AC-17 | `l2.test.ts` › *AC-15*, *AC-17* |
| T3 investigation rules + required fields | T1, T2 | AC-1, AC-3, AC-5, AC-6, AC-8, AC-10 | `investigate.test.ts`; `l2.test.ts` › *AC-8*, *AC-10* |
| T4 L2 agent, prompt, offline, pipeline | T3 | AC-2, AC-4, AC-9, AC-11..AC-14, AC-16, AC-18 | `l2.test.ts` |
| T5 evals + CI | T4 | AC-19 | `score.test.ts`; `pnpm eval --cases evals/cases/l2.v1.json --gate` |
| T6 demo + README | T4 | AC-20 | live check |

## Testing strategy
- Unit: `pnpm test` (scripted model). Evals: l0, l1, l2 sets offline with `--require-all --gate`.
- Live: CI `eval-live` runs the l2 set on the real model (informational; baseline from the first run).

## Risks & mitigations
- The real L0 model may answer a double-charge question from the refunds article → L2 cases ask for
  a person explicitly (the realistic path); escalation itself never depends on the model.
- Probes touching other customers' l1 cases → anomalies exist only for the new customer cust-004.

## Red-flags check
- [x] Every AC maps to a task and a named test
- [x] Dependencies form a DAG
- [x] Every Acceptance is measurable
- [x] No spec was authored or edited here
