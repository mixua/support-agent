# Implementation Plan: L1 frontline — classification, routing and handover

Source: `specs/2026-12-10-l1-routing-handoff/spec.md` (approved, AC-1..AC-21).

## Overview
Add `app/src/l1/`: after an L0 handoff, one classification model call picks a category from the
domain's routing table, code maps it to a queue and a priority, and a test-env ticket store opens
(or updates) the conversation's ticket with the L0 packet and a new L1 packet. A `createSupport()`
pipeline wires L0 → L1; the demo and a new `l1` eval case set use it, `l0` v1 stays L0-only.

## Execution mode
single-agent (one pass) — small change set, every task touches the shared pipeline wiring.
Review gates: `architecture-reviewer` ∥ `security-reviewer` ∥ `plan-verifier`, then `/pr-self-review`.

## Requirements (verified)
- R-Route: AC-1..AC-5 · R-Handover: AC-6..AC-8 · R-Ticket: AC-9..AC-13 · R-Safety: AC-14, AC-15 ·
  R-Ops: AC-16..AC-21

## Open questions & recommendations
- Q1 Classify with a model or with rules? → default: one model call (the brief says "classify");
  the queue mapping and priority stay in code so the model cannot pick a queue or raise priority.
- Q2 Classify every turn or only handoffs? → default: only handoffs. L0-resolved turns need no
  queue, and their cost stays at the baseline.
- Rec1 The customer-visible guarantee "asks for a person → a person" is enforced before any model
  call (L0 pre-check + L1 fallback), so 100 % does not depend on model quality.

## Affected modules & contracts
- `app/fixtures/standards-portal/routing.json` (new) + loader in `app/src/domain/load.ts`.
- `app/src/contracts/handoff.ts` — `StepTried.step` += `classify`, `route` (additive).
- `app/src/llm/provider.ts`, `offline.ts` — request context becomes a union (`l0_turn` | `l1_classify`).
- `app/src/adapters/tickets.ts` (new) — test-env ticket store.
- `app/src/l1/` (new) — prompt, model output, classifier, priority rules, L1 packet, `L1Agent`.
- `app/src/pipeline.ts` (new) + `app/src/index.ts` — `createSupport()`.
- `app/src/cli/demo.ts` — L1 scenarios, ticket print-out.
- `app/evals/` — `l1.v1.json`, scorer (queue, priority, ticket completeness, routing metric),
  runner (`pipeline` field per case set), offline baseline `l1.v1.offline.json`.
- `.github/workflows/app.yml` — run the `l1` set in `check` and `eval-live`.

## DAG
| Task | Lane | Depends-on | ACs | Named tests |
|---|---|---|---|---|
| T1 routing fixture + loader | data | none | 18 | `domain.test.ts` › *routing table* |
| T2 contract + provider context union + offline classifier | shared | T1 | 17 | `providers.test.ts` › *offline classifies* |
| T3 ticket store adapter | tools | none | 9, 12, 13 | `l1.test.ts` › *AC-12*, *AC-13* |
| T4 L1 prompt + output schema | l1 | T2 | 14, 15 | `l1-prompt.test.ts` |
| T5 L1 agent + packet + priority | l1 | T3, T4 | 1–11, 15, 16 | `l1.test.ts` (one test per AC) |
| T6 pipeline + demo | cli | T5 | 11, 21 | live check `pnpm demo` |
| T7 evals: cases, scorer, runner, baseline, CI | evals | T6 | 19, 20 | `score.test.ts` › *routing*, `pnpm eval --cases evals/cases/l1.v1.json --gate` |

Order: T1 → T2 → {T3, T4} → T5 → T6 → T7.

## Testing strategy
- Unit: `cd app && pnpm test && pnpm typecheck` (scripted fake model only).
- Evals: `pnpm eval --provider offline --require-all --gate` (l0) and the same with
  `--cases evals/cases/l1.v1.json`; live via CI `eval-live` (OpenRouter, informational).
- Live check: `pnpm demo` shows L1 scenarios with tickets.

## Risks & mitigations
- Real model answers a "gap" case from a loosely related article → choose gap questions clearly
  outside the KB; the first live run becomes the baseline.
- Extra call raises cost per request → only on handoffs; `l0` v1 stays L0-only (AC-20).

## Red-flags check
- [x] Every AC maps to a task and a named test
- [x] Dependencies form a DAG
- [x] Every Acceptance is measurable
- [x] No spec was authored or edited here
