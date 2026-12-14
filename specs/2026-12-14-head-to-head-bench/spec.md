# Spec: Head-to-head benchmark and self-hosted model   |   Spec ID: SPEC-2026-12-14-head-to-head-bench   |   Status: approved (2026-12-14)
Supersedes: none

## Problem & why
A business audience asks how the demo compares with ready-made support agents, and whether it can run
on a company's own (fine-tuned, self-hosted) model. A feature table cannot answer that; numbers on the
same cases can. Approved by the user on 2026-12-14 after the market comparison.

**User:** demo presenter, technical evaluator.

## Goals / Non-goals
- Goal: run our pipeline on any OpenAI-compatible server (Ollama, vLLM, LM Studio, TGI, LiteLLM, own-cloud gateway).
- Goal: run the same eval cases through other agent platforms (Parlant, Dify) with the same KB, tools,
  queue list and model, and score everyone with one scorer.
- Non-goal: comparing closed SaaS agents (Intercom Fin, Zendesk): no API to run our cases without a paid trial.
- Non-goal: fine-tuning a model; the provider makes a fine-tuned model a config change.

## Out of scope
- L2 cases: the other platforms have no back-office records and build no specialist packet.
- Priority, clarify and packet completeness: only our pipeline reports them.

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Eval cases | `[reused: SPEC-2026-12-10-eval-report]` `l0`, `l1`, `l1-conversation` sets | run fails with the missing file |
| KB, orders, customers, routing | `[reused: SPEC-2026-12-10-foundation-l0, l1]` domain fixtures | — |
| Model calls | `[new]` via the external platform or `openai-compatible` | case scored as failed with the error |

## Acceptance criteria (EARS)
- AC-1: WHEN `LLM_PROVIDER=openai-compatible` with `LLM_BASE_URL` and `LLM_MODEL`, the pipeline shall send every model call to `<base>/chat/completions` and nowhere else.   _(observable: providers.test.ts)_
- AC-2: IF `LLM_BASE_URL` or `LLM_MODEL` is missing, THEN provider selection shall fail with a message naming it.   _(observable: providers.test.ts)_
- AC-3: The provider shall report cost only when the server reports it, else "not reported".   _(observable: providers.test.ts)_
- AC-4: WHEN `pnpm bench` runs, the system shall serve KB search, order status, password reset and handoff as HTTP tools against a fresh test environment per case, with the signed-in customer bound by the runner.   _(observable: bench.test.ts)_
- AC-5: IF an anonymous session asks for an order, THEN the tool shall refuse before the order system is called.   _(observable: bench.test.ts)_
- AC-6: IF a handoff names a queue not in the routing table, THEN it shall be rejected and not recorded.   _(observable: bench.test.ts)_
- AC-7: Every agent (ours and external) shall be scored by `evals/bench/score.ts` on accuracy, escalation, routing, human request → person, false escalations, uncited answers, cost and time per case.   _(observable: bench.test.ts)_
- AC-8: WHEN an agent call fails, the case shall count as failed and the run shall continue.   _(observable: run.ts)_
- AC-9: Each run shall write `evals/bench/results/<label>.json` and rebuild one comparison table from all result files, stating the sample size.   _(observable: bench.test.ts)_

## Edge cases
- Slow CPU models: `LLM_TIMEOUT_MS` (default 120 s) and `--timeout` for external agents (default 180 s).
- Servers without `response_format`: `LLM_JSON_MODE=0`.
- Spend: OpenRouter runs keep `LLM_BUDGET_USD`; Parlant and Dify spend on their own key, watched on the OpenRouter Activity page.
