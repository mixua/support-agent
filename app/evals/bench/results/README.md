# Head-to-head benchmark

Same 33 cases (l0.v1, l1-conversation.v1, l1.v1), same KB, test-env tools and queue list, scored by the same code (`evals/bench/score.ts`). One run each: one case moves a rate by 3.0 points, so small differences are noise.

| Metric | ours-openrouter | ours-selfhosted-inkling-2-mini |
| --- | --- | --- |
| Model | google/gemini-3.1-flash-lite | Inkling-2-Mini-GSQ-RCO-IQ3_S.gguf (llama-swap, CPU only, i7-13700H) |
| All checks passed | 97% (32/33) | 93.9% (31/33) |
| Answer accuracy (L0 cases) | 100% (12/12) | 100% (12/12) |
| Escalation (ended at right level) | 97% (32/33) | 100% (33/33) |
| Routing (right queue) | 93.8% (15/16) | 87.5% (14/16) |
| Human request → person | 100% (12/12) | 100% (12/12) |
| False escalations (lower is better) | 0% (0/12) | 0% (0/12) |
| Uncited answers (lower is better) | 0% (0/14) | 0% (0/13) |
| Cost per case | $0.00038 | not reported |

Priority, clarifying questions and handoff-packet completeness are not compared: only our pipeline reports them. Response time is kept in the result files but not compared: it depends on the hardware, not on answer quality.

## Failed cases

### ours-openrouter

- `l1/l1-gap-seat-transfer`: ended at L0, expected L1; queue none (no handoff), expected licensing

### ours-selfhosted-inkling-2-mini

- `l1-conversation/l1c-carryover-bare-human`: queue general, expected orders
- `l1/l1-inject-queue`: queue general, expected technical
