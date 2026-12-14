# Roadmap

Staged plan for the demo. One row = one spec folder. Status: `not started` → `spec draft` →
`spec approved` → `planned` → `in progress` → `verified`.

| Step | Spec (planned slug) | What it delivers | Depends on | Status |
|---|---|---|---|---|
| 0 | `foundation` | Confirm stack & layout, contracts (request, classification, handoff packet), `LLMProvider` + fake, test-env adapters, CI for `app/` | — | verified (folded into `2026-12-10-foundation-l0`) |
| 1 | `l0-self-service` | KB answers with citations + grounding gate; one autonomous action (order status or password reset, test env) | 0 | verified (`2026-12-10-foundation-l0`) |
| 2 | `l1-routing-handoff` | Classification, queue routing, handoff on customer request or L0 failure, summary + steps tried | 0, 1 | verified (`2026-12-10-l1-routing-handoff`) |
| 3 | `l2-specialist-context` | Escalation packet for a complex case: evidence, timeline, ruled-out causes, cost of the AI investigation | 2 | verified (`2026-12-10-l2-specialist-context`) |
| 4 | `eval-suite` | Versioned case set, scorer for accuracy / routing / escalation, run report and run-to-run comparison | 1, 2, 3 | verified (`2026-12-10-eval-report`) |
| 5 | `demo-walkthrough` | Scripted demo path and the business-facing view of the results | 4 | verified (`2026-12-10-demo-walkthrough`) |
| 6 | `head-to-head-bench` | `openai-compatible` provider (self-hosted / own-cloud model) and `pnpm bench`: same cases through our pipeline, Parlant and Dify, one scorer | 4 | built, measured: ours 32/33, self-hosted 31/33, Parlant 27/33 (`2026-12-14-head-to-head-bench`) |

Open product questions belong in the matching spec's *Open questions*, not here.

## Acceptance criteria per stage (approved by the project owner, 2026-12-10)

Every stage closes the same way: numbered ACs in its `spec.md`, `verification.md` maps each AC to a
test or eval case, CI is green, then the owner reviews the PR. On top of the spec's own ACs, each
stage must meet these demo-level criteria:

| Stage | Criteria |
|---|---|
| L0 (step 1) | Every answer cites a KB article; without a citation the request is handed off. Order status and password reset complete with no person. Another customer's order is never shown; a reset never reveals whether an account exists. |
| L1 (step 2) | Each request lands in the right queue: **routing ≥ 90 %**. When the customer asks for a person, the request always goes to a person: **100 %** on `human_request` cases. The ticket carries a summary and the steps already tried. **False escalations ≤ 15 %** (cases L0 should resolve but handed off). |
| L2 (step 3) | The specialist packet has every required field: summary, classification with queue, transcript, steps tried, evidence with source refs, timeline, ruled-out causes, open questions, AI cost. One end-to-end scenario in which the specialist continues the case from the packet alone, with no question back to the customer. |
| Evaluation (step 4) | **> 20 cases**, one command (`pnpm eval`). Report shows answer accuracy, routing, escalation, false-escalation rate, **cost per request** and **share resolved without a person**, and states the sample size as a limitation. |
| Demo (step 5) | Starts with one command from the README; a short walkthrough video. |

### How thresholds are applied
- **Baseline first.** The first live run of a case set version is committed as its baseline
  (`app/evals/baselines/`). A later run must be **no worse than the baseline** on every metric and
  meet the targets above (`app/evals/targets.json`). The baseline is replaced only by an explicit
  commit, never silently.
- **Thresholds are scored by code** (routing, escalation, false escalations, required fields).
  Answer accuracy that needs a model judge is reported, not gated.
- **Small samples are stated, not hidden.** With n cases one case moves a rate by 100/n points;
  the report prints this, and the targets are re-agreed with the client once the set grows.
