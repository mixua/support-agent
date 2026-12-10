# Verification: Evaluation report — one command, one business-readable result

Spec: `SPEC-2026-12-10-eval-report` (AC-1..AC-11) · Plan: `plan.md` (single-agent).

## AC → test / eval matrix
| AC | Evidence | Status |
|---|---|---|
| 1 | `pnpm eval --provider offline` writes `evals/results/report-offline.{md,json,html}` over 38 cases (l0 14, l1 15, l2 9); CI `check` | pass |
| 2 | `pnpm eval --cases evals/cases/l1.v1.json` — per-case console + results JSON, as before | pass |
| 3 | `report.test.ts` › *AC-3 + AC-5* | pass |
| 4 | `report.test.ts` › *AC-4* | pass |
| 5 | `report.test.ts` › *AC-3 + AC-5* | pass |
| 6 | `report.test.ts` › *AC-6* | pass |
| 5 (one set misses) | `report.test.ts` › *AC-5: the headline shows a miss when one set misses …* | pass |
| 7 | `score.test.ts` › *AC-7* (2 tests); offline baselines re-recorded with `selfServed` / `clarified` | pass |
| 8 | `report.test.ts` › *AC-8* | pass |
| 9 | CI `check`: `pnpm eval --provider offline --require-all --gate` | pass |
| 10 | `report.test.ts` › *AC-10* | pass |
| 11 | `--write-baseline` wrote all three offline baselines (this commit); CI `eval-live` | pass |

## Results
Offline stand-in, 38 cases × 1 run: every case passes, every target and baseline met. Real-model
numbers come from CI `eval-live` (2 runs) and appear in its job summary.

## Known limits
- Live baselines recorded before AC-7 have no `selfServed` / `clarified`; those two are not compared
  until the next live baseline is committed.
