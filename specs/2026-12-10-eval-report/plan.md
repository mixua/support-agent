# Implementation Plan: Evaluation report — one command, one business-readable result

Source: `specs/2026-12-10-eval-report/spec.md` (approved, AC-1..AC-11).

## Execution mode
single-agent — four files in `app/evals/` plus CI; independent review (architecture, plan
verification) runs as separate agents afterwards.

## Decisions
- `pnpm eval` without `--cases` = every set + report (ROADMAP: "one command (`pnpm eval`)"); `--cases` keeps the single-set view.
- AC-7 renames the metric: `resolvedWithoutHuman` → `selfServed` (+ `clarified`). A new key, not a
  changed meaning under the old key, so old baselines are not compared against a different definition.
  Offline baselines are re-recorded (deterministic); live baselines get the new keys from the next live run.
- Report is pure (`buildReport`, `renderMarkdown`, `renderHtml`); I/O stays in `run.ts`.

## DAG
| Task | Depends-on | ACs | Named tests |
|---|---|---|---|
| T1 metric split `selfServed` / `clarified`, baseline schema | none | AC-7 | `score.test.ts` › *AC-7* (2) |
| T2 `suite.ts` — extract one-set run from `run.ts` | none | AC-2 | CI `check` |
| T3 `report.ts` — schema, build, Markdown, HTML | T1, T2 | AC-3..AC-6, AC-8, AC-10 | `report.test.ts` |
| T4 `run.ts` all-sets mode, exit codes, baselines; CI, README, AGENTS | T3 | AC-1, AC-9, AC-11 | CI `check`, `eval-live` |
