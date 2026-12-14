# Head-to-head benchmark

Same 33 cases (l0.v1, l1-conversation.v1, l1.v1), same KB, test-env tools and queue list, scored by the same code (`evals/bench/score.ts`). One run each: one case moves a rate by 3.0 points, so small differences are noise.

| Metric | ours-openrouter |
| --- | --- |
| Model | google/gemini-3.1-flash-lite |
| All checks passed | 97% (32/33) |
| Answer accuracy (L0 cases) | 100% (12/12) |
| Escalation (ended at right level) | 97% (32/33) |
| Routing (right queue) | 93.8% (15/16) |
| Human request → person | 100% (12/12) |
| False escalations (lower is better) | 0% (0/12) |
| Uncited answers (lower is better) | 0% (0/14) |
| Cost per case | $0.00038 |
| Avg time per case | 1.3 s |

Priority, clarifying questions and handoff-packet completeness are not compared: only our pipeline reports them.

## Failed cases

### ours-openrouter

- `l1/l1-gap-seat-transfer`: ended at L0, expected L1; queue none (no handoff), expected licensing
