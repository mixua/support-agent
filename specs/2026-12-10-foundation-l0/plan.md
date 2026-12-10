# Implementation Plan: Foundation + L0 AI self-service

Source: `specs/2026-12-10-foundation-l0/spec.md` (AC-1..AC-24).

## Overview
Create the `app/` package: domain fixtures, zod contracts (turn result, handoff packet, ticket), one
LLM seam with three providers (scripted fake for tests, offline heuristic stand-in, OpenRouter),
test-environment adapters for orders and identity, the L0 pipeline with a mechanical grounding
gate, a demo CLI and the L0 eval runner.

## Execution mode
single-agent (one pass) — the package is new, tasks share contracts, and the total size is small.

## Requirements (verified)
- R-KB: AC-1..AC-4 · R-Tools: AC-5..AC-13 · R-Handoff: AC-14..AC-16 · R-Safety: AC-17..AC-19 ·
  R-Ops: AC-20..AC-24

## Open questions & recommendations
- Q1 Retrieval → default: BM25 over title + tags + body, top 3; swap later if the KB grows.
- Q2 Offline model → default: a keyword heuristic that picks an intent and quotes the best
  article; it exists so the demo and CI run without a key, not to score well.
- Rec1 Tool replies are templated from records (no second model call): cheaper and cannot invent
  tracking numbers (AC-5).

## Affected modules & contracts
- `app/` — new package (pnpm, TypeScript ESM, vitest, zod; no other runtime deps).
- `app/fixtures/standards-portal/` — KB (15 articles), customers, orders.
- Contracts: new `app/src/contracts/{turn,handoff,ticket}.ts`.
- CI: new `.github/workflows/app.yml` (path filter `app/**`).

## DAG
| Task | Lane | Depends-on | ACs | Named tests |
|---|---|---|---|---|
| T1 package + contracts | shared | none | 15 | `contracts.test.ts` › *packet validates* |
| T2 fixtures + loader | data | T1 | 22 | `domain.test.ts` › *loads alternative domain*, *rejects duplicate ids* |
| T3 KB retrieval | kb | T2 | 1 | `retrieval.test.ts` › *ranks download article first* |
| T4 LLM seam + providers + trace | llm | T1 | 16, 20, 21 | `providers.test.ts` › *openrouter maps usage*, `l0.test.ts` › *trace totals* |
| T5 test-env adapters + audit | tools | T2 | 5–13 | `adapters.test.ts` › *reset idempotent*, *rate limit*, *masks e-mail*, *refuses non-test adapter* |
| T6 prompt + untrusted wrapping | l0 | T3 | 18 | `prompt.test.ts` › *neutralises delimiter* |
| T7 L0 pipeline + grounding gate + handoff builder | l0 | T4, T5, T6 | 1–9, 14–17, 19 | `l0.test.ts` (one test per AC) |
| T8 eval runner + case set v1 | evals | T7 | 23 | `scorer.test.ts`; `pnpm eval` |
| T9 demo CLI | demo | T7 | 24 | live check `pnpm demo` |
| T10 CI | ci | T8 | 21 | workflow green without key |

Parallel: T1 → {T2, T4} → {T3, T5} → T6 → T7 → {T8, T9} → T10.

## Phased tasks

### Phase 1 — foundation
- [ ] **T1 package + contracts [AC-15]** — `app/package.json`, `tsconfig.json`, `src/contracts/*`.
  Acceptance: `pnpm typecheck` passes.
- [ ] **T2 fixtures + loader [AC-22]** — `fixtures/standards-portal/{kb/*.md,customers.json,orders.json}`,
  `src/domain/load.ts`; `DOMAIN` env var selects the folder. Acceptance: `domain.test.ts` green.
- [ ] **T4 LLM seam [AC-16, AC-20, AC-21]** — `src/llm/{provider,scripted,offline,openrouter,select}.ts`.
  Acceptance: `providers.test.ts` green (OpenRouter tested with a stubbed `fetch`).

### Phase 2 — L0
- [ ] **T3 retrieval [AC-1]** — `src/kb/search.ts`.
- [ ] **T5 adapters [AC-5..AC-13]** — `src/adapters/{orders,identity,audit,env}.ts`.
- [ ] **T6 prompt [AC-18]** — `src/l0/prompt.ts`, output schema `src/l0/model-output.ts`.
- [ ] **T7 pipeline [AC-1..AC-9, AC-14..AC-17, AC-19]** — `src/l0/{agent,grounding,handoff,replies}.ts`.
  Acceptance: `pnpm test` green.

### Phase 3 — evals, demo, CI
- [ ] **T8 evals [AC-23]** — `evals/cases/l0.v1.json`, `evals/{run,score}.ts`, results to `evals/results/`.
- [ ] **T9 demo [AC-24]** — `src/cli/demo.ts` scripted scenarios + `--interactive`.
- [ ] **T10 CI [AC-21]** — typecheck, tests, offline eval (blocking); model eval informational with key.

## Testing strategy
- Unit: `cd app && pnpm test` (scripted fake model only) · Evals: `pnpm eval` (offline) /
  `pnpm eval --provider openrouter` · Live check: `pnpm demo`.

## Risks & mitigations
- Real model returns prose around JSON → extract the first JSON object; invalid → `model_error` handoff.
- Offline heuristic scores lower than a real model → results are labelled per provider. The
  offline run is deterministic, so CI gates on it passing every case (it guards the pipeline, not
  model quality); the real-model run is informational.

## Red-flags check
- [x] Every AC maps to a task and a named test
- [x] Dependencies form a DAG
- [x] Every Acceptance is measurable
- [x] No spec was authored or edited here
