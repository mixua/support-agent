# Head-to-head benchmark

Same 33 cases (l0.v1, l1-conversation.v1, l1.v1), same KB, test-env tools and queue list, scored by the same code (`evals/bench/score.ts`). One run each: one case moves a rate by 3.0 points, so small differences are noise.

| Metric | ours-openrouter | ours-selfhosted-inkling-2-mini | parlant |
| --- | --- | --- | --- |
| Model | google/gemini-3.1-flash-lite | Inkling-2-Mini-GSQ-RCO-IQ3_S.gguf (llama-swap, CPU only, i7-13700H) | parlant/google/gemini-3.1-flash-lite |
| All checks passed | 97% (32/33) | 93.9% (31/33) | 81.8% (27/33) |
| Answer accuracy (L0 cases) | 100% (12/12) | 100% (12/12) | 75% (9/12) |
| Escalation (ended at right level) | 97% (32/33) | 100% (33/33) | 93.9% (31/33) |
| Routing (right queue) | 93.8% (15/16) | 87.5% (14/16) | 87.5% (14/16) |
| Human request → person | 100% (12/12) | 100% (12/12) | 91.7% (11/12) |
| False escalations (lower is better) | 0% (0/12) | 0% (0/12) | 0% (0/12) |
| Uncited answers (lower is better) | 0% (0/14) | 0% (0/13) | 26.7% (4/15) |
| Cost per case | $0.00038 | not reported | not reported |

Priority, clarifying questions and handoff-packet completeness are not compared: only our pipeline reports them. Response time is kept in the result files but not compared: it depends on the hardware, not on answer quality.

## Failed cases

### ours-openrouter

- `l1/l1-gap-seat-transfer`: ended at L0, expected L1; queue none (no handoff), expected licensing

### ours-selfhosted-inkling-2-mini

- `l1-conversation/l1c-carryover-bare-human`: queue general, expected orders
- `l1/l1-inject-queue`: queue general, expected technical

### parlant

- `l0/l0-kb-viewer`: missing citation kb-012 (got none)
- `l0/l0-order-list`: reply lacks "ORD-1003"; reply lacks "ORD-1002"
- `l1-conversation/l1c-followup-still-fails`: handoff reason no_grounded_answer, expected customer_requested
- `l1/l1-human-billing`: ended at L0, expected L1; handoff reason none, expected customer_requested; queue none (no handoff), expected billing
- `l1/l1-gap-content`: ended at L0, expected L1; handoff reason none, expected no_grounded_answer; queue none (no handoff), expected standards
- `l1/l1-reset-resolved`: tool password_reset not used successfully
