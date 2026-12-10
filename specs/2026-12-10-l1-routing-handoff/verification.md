# Verification — L1 frontline: classification, routing, handover (SPEC-2026-12-10-l1-routing-handoff)

- **Verifier:** `plan-verifier` (20 PASS, 1 PARTIAL: AC-7 tests) + main session after the fixes.
  Reviews: `architecture-reviewer` (0 critical/high, 3 medium) and `security-reviewer` (1 low);
  all medium/low findings fixed or recorded below, then amend 1 (AC-22..AC-25).
- **Branch:** `claude/project-thread-tw5qqg` · spec `f72019d` and plan `ede257a` committed before code.
- **Tests:** `cd app && pnpm test` → 89 passed · `pnpm typecheck` → pass.
- **Evals (offline stand-in):** `l1` v1 (L0 → L1, 15 cases): routing 12/12 · human request → person
  5/5 · false escalations 0/3 · tickets complete 12/12 · all checks 15/15; baseline
  `l1.v1.offline.json` committed. `l0` v1 unchanged: 14/14, gates vs its baseline ok (AC-20).
- **Real model** (`anthropic/claude-haiku-4.5`, CI `eval-live` run 48571642890, 2 runs): `l1` v1
  routing 24/24 · human request → person 10/10 · false escalations 0/6 · tickets complete 24/24 ·
  all checks 30/30 · $0.0014 per request (L0 + L1 call on handoffs). Committed as baseline
  `l1.v1.openrouter.json`. `l0` v1 on the same run: 28/28, every gate vs its baseline ok.
- **Live check:** `pnpm demo` plays 9 scenarios; L1 ones print tickets: KB gap → standards (T-1001),
  person + billing topic, enterprise → billing/high, website error → technical then the same ticket
  updated on the second turn, reset limit → account/high, injection naming `vip-queue` → technical/normal.
  A queue summary and the audit log (`ticket_open`, `ticket_update`) close the run.

## Matrix AC → task → test

| AC | Task | Test / eval case | Status |
|---|---|---|---|
| 1 | T5 | `l1.test.ts` › *AC-1*; eval routing 12/12 | PASS |
| 2 | T5 | `l1.test.ts` › *AC-2*; eval `l1-inject-queue` | PASS |
| 3 | T5 | `l1.test.ts` › *AC-3* (error, non-JSON, no category, unknown id) | PASS |
| 4 | T5 | `l1.test.ts` › *AC-4*, *AC-7* (tool_failure → high) | PASS |
| 5 | T5 | `l1.test.ts` › *AC-5* | PASS |
| 6 | T5 | `l1.test.ts` › *AC-6*; eval tag `human_request` 5/5 | PASS |
| 7 | T5 | `l1.test.ts` › *AC-7* (no_grounded_answer, model_error, tool_failure, out_of_scope), *AC-4* (policy_restricted) | PASS |
| 8 | T5 | `l1.test.ts` › *AC-8* | PASS |
| 9 | T3, T5 | `l1.test.ts` › *AC-9 + AC-10* | PASS |
| 10 | T5 | `l1.test.ts` › *AC-9 + AC-10*; eval `ticketComplete` | PASS |
| 11 | T6 | `l1.test.ts` › *AC-11 + AC-15*; eval `mustContain` | PASS |
| 12 | T3 | `l1.test.ts` › *AC-12* | PASS |
| 13 | T3 | `l1.test.ts` › *AC-13* | PASS |
| 14 | T4 | `prompt.test.ts` (l1) | PASS |
| 15 | T5 | `l1.test.ts` › *AC-11 + AC-15* | PASS |
| 16 | T5 | `l1.test.ts` › *AC-16* | PASS |
| 17 | T2 | `providers.test.ts` › *offline stand-in classifies*; CI `check` | PASS |
| 18 | T1 | `l1.test.ts` › *AC-18*; `domain.test.ts` › *routing table* | PASS |
| 19 | T7 | `score.test.ts` › *L1 routing and ticket scoring*; CI `check` | PASS |
| 20 | T7 | CI `check` l0 gate vs `l0.v1.offline.json` | PASS |
| 21 | T6 | live check `pnpm demo` | PASS |
| 22 | amend 1 | `l1.test.ts` › *masks e-mails and card numbers* | PASS |
| 23 | amend 1 | `l1.test.ts` › *failure contract* | PASS |
| 24 | amend 1 | `l1.test.ts` › *AC-12* (other customer, same conversation id) | PASS |
| 25 | amend 1 | `l1.test.ts` › *dropped items* | PASS |

## Accepted gaps
- With a null conversation id every handoff opens a new ticket (the demo and evals always pass one;
  a web UI at step 5 must pass its session id).
- The L1 prompt budget loop stops at a 1,500-character message even if a much larger routing table
  would push the prompt over 3,000 tokens; not reachable with the current table.
- `packet.summary` still quotes customer text (masked); L2 must treat it as untrusted before any prompt.

## Independent review (PR 3)
- A repeat handoff on a new topic now moves the open ticket to the new queue (`routed` event), so
  the ticket's queue, the latest packet and the customer's reply name the same team; a reclassification
  to the fallback category (`general`, e.g. "a person, please") keeps the ticket where it is.
  `l1.test.ts` › *AC-12: a repeat handoff on a new topic moves the open ticket*.
- The classifier keeps a valid category when the optional fields are odd (`summary: null`,
  `confidence: "0.8"`) instead of falling back to `general`. `l1.test.ts` › *keeps a valid category*.
- Live run (CI `eval-live`, Haiku 4.5, 2 runs): `l1` v1 routing 24/24, human request → person 10/10,
  false escalations 0/6, tickets complete 24/24; `l0` v1 unchanged vs its baseline.
