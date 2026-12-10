# Roadmap

Staged plan for the demo. One row = one spec folder. Status: `not started` → `spec draft` →
`spec approved` → `planned` → `in progress` → `verified`.

| Step | Spec (planned slug) | What it delivers | Depends on | Status |
|---|---|---|---|---|
| 0 | `foundation` | Confirm stack & layout, contracts (request, classification, handoff packet), `LLMProvider` + fake, test-env adapters, CI for `app/` | — | in progress (folded into `2026-12-10-foundation-l0`) |
| 1 | `l0-self-service` | KB answers with citations + grounding gate; one autonomous action (order status or password reset, test env) | 0 | in progress (`2026-12-10-foundation-l0`) |
| 2 | `l1-routing-handoff` | Classification, queue routing, handoff on customer request or L0 failure, summary + steps tried | 0, 1 | not started |
| 3 | `l2-specialist-context` | Escalation packet for a complex case: evidence, timeline, ruled-out causes, cost of the AI investigation | 2 | not started |
| 4 | `eval-suite` | Versioned case set, scorer for accuracy / routing / escalation, run report and run-to-run comparison | 1, 2, 3 | not started |
| 5 | `demo-walkthrough` | Scripted demo path and the business-facing view of the results | 4 | not started |

Open product questions belong in the matching spec's *Open questions*, not here.
