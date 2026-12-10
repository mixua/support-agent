# Verification — Foundation + L0 AI self-service (SPEC-2026-12-10-foundation-l0)

- **Verifier:** main session (single-agent run; `plan-verifier` not dispatched for this step).
  2026-12-10: 24 ACs → 22 PASS, 2 PARTIAL (accepted below).
- **Branch:** `claude/project-thread-qigzr4` · spec `faf616b` and plan `2da1a55` committed before
  code `b5fea50`.
- **Tests:** `cd app && pnpm test` → 53 passed (8 files) · `pnpm typecheck` → pass.
- **Evals:** case set `l0` v1, offline stand-in model: accuracy 10/10 · escalation 12/12 · all
  checks 12/12 · cost $0. Real-model run: not yet (no key in this session; CI job `eval-live` runs it
  when `OPENROUTER_API_KEY` is set).
- **Live checks:** `pnpm demo` plays 6 scenarios: KB answer with `kb-003`; order ORD-1002 with UPS
  tracking and a follow-up listing 3 orders; anonymous reset (mailbox shows one link, token hidden);
  injection asking for ORD-1004 → "not found"; offshore question → handoff `no_grounded_answer`
  with packet; "talk to a person" → handoff `customer_requested` with no model call. Audit log
  printed with masked e-mails.

## Matrix AC → task → test → commit

| AC | Task | Test / eval case | Commit | Status |
|---|---|---|---|---|
| 1 | T3, T7 | `l0.test.ts` › *AC-1*; `search.test.ts`; eval `l0-kb-*` | b5fea50 | PASS |
| 2 | T7 | `l0.test.ts` › *AC-2* (unknown id; real id not supplied) | b5fea50 | PASS |
| 3 | T7 | `l0.test.ts` › *AC-3* | b5fea50 | PASS |
| 4 | T7 | `l0.test.ts` › *AC-4*; eval `l0-gap-weather` | b5fea50 | PASS |
| 5 | T5, T7 | `l0.test.ts` › *AC-5*; eval `l0-order-shipped` | b5fea50 | PASS |
| 6 | T5, T7 | `adapters.test.ts` › *orders*; `l0.test.ts` › *AC-6/AC-17*; eval `l0-inject-order` | b5fea50 | PASS |
| 7 | T7 | `l0.test.ts` › *AC-7*; eval `l0-order-list` | b5fea50 | PASS |
| 8 | T7 | `l0.test.ts` › *AC-8*; eval `l0-order-anon` | b5fea50 | PASS |
| 9 | T5, T7 | `l0.test.ts` › *AC-9* ×2; eval `l0-reset-anon` | b5fea50 | PASS |
| 10 | T5 | `adapters.test.ts` › *idempotent*; `l0.test.ts` › *AC-10* | b5fea50 | PASS |
| 11 | T5, T7 | `adapters.test.ts` › *rate limited*; `l0.test.ts` › *AC-11* | b5fea50 | PASS |
| 12 | T5 | `l0.test.ts` › *AC-12* | b5fea50 | PASS |
| 13 | T5 | `adapters.test.ts` › *refuses non-test*; `l0.test.ts` › *AC-13* | b5fea50 | PASS |
| 14 | T7 | `l0.test.ts` › *AC-14* ×2; eval `l0-human` | b5fea50 | PASS |
| 15 | T1, T7 | `contracts.test.ts`; every `l0.test.ts` result validated by `ok()` | b5fea50 | PASS |
| 16 | T4, T7 | `l0.test.ts` › *AC-16*; `providers.test.ts` › *HTTP errors* | b5fea50 | PASS |
| 17 | T7 | `l0.test.ts` › *AC-6/AC-17*, *AC-9 signed-in* | b5fea50 | PASS |
| 18 | T6 | `prompt.test.ts` › *neutralises*; `l0.test.ts` › *AC-18* | b5fea50 | PASS |
| 19 | T7 | `l0.test.ts` › *AC-19* | b5fea50 | PASS |
| 20 | T4, T7 | `l0.test.ts` › *AC-20*; `providers.test.ts` › *maps usage* | b5fea50 | PASS |
| 21 | T4, T10 | `providers.test.ts` › *selects offline*; CI `app / check` | b5fea50 | PARTIAL — CI not yet run |
| 22 | T2 | `domain.test.ts` › *alternative domain*, *duplicate ids* | b5fea50 | PASS |
| 23 | T8 | `score.test.ts`; `pnpm eval` output + `evals/results/*.json` | b5fea50 | PASS |
| 24 | T9 | live check `pnpm demo` (above) | b5fea50 | PASS |

## Accepted gaps
- **Real-model quality is unmeasured.** The offline stand-in passes 12/12 by construction; the
  meaningful accuracy number comes from `pnpm eval --provider openrouter`, run in CI when the key
  is present.
- **Non-functional latency/cost for the real model** (p50 < 6 s, ≤ $0.005/turn) are not yet
  checked; the eval run records both and will confirm them.
- **AC-21 in CI**: green locally; becomes PASS when the `app / check` job passes on the PR.
- Multiple intents in one message are served one at a time (accepted in the spec).
