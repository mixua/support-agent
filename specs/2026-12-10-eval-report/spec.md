# Spec: Evaluation report — one command, one business-readable result   |   Spec ID: SPEC-2026-12-10-eval-report   |   Status: approved
Supersedes: none · Roadmap step 4 (`eval-suite`). Criteria approved by the owner on 2026-12-10 (`specs/ROADMAP.md`).

## Problem & why
The L0, L1 and L2 case sets, scorer, targets and baselines exist, but a run prints one console block
per set and three commands are needed. A business audience needs one result: how accurate the
answers are, whether requests reach the right queue and level, how often a person was needed, what a
request costs, and how far the numbers can be trusted. The current "resolved without a person"
metric also counts clarifying questions ("please sign in") as resolved, which overstates self-service.

**User:** demo presenter, client stakeholder; later the web UI (step 5) that shows the report.

## Goals / Non-goals
- Goal: `pnpm eval` runs every case set and writes one report (Markdown, JSON, HTML).
- Goal: clarifying questions are counted on their own and never as resolved.
- Non-goal: a model judge for answer accuracy (scoring stays deterministic, by code).
- Non-goal: run history / trend charts; comparison is against the committed baseline only.

## Out of scope
- New case sets or pipeline behaviour — the 38 existing cases (14 + 15 + 9) already exceed 20.
- The web UI itself (step 5) — it reads the JSON report.

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Case sets `evals/cases/*.json` | `[reused: foundation-l0, l1, l2]` | no files → exit 1 with a message |
| Targets `evals/targets.json` | `[reused]` | exit 1 |
| Baselines `evals/baselines/<set>.v<n>.<provider>.json` | `[reused]` | report says "no baseline", gates on targets only |
| Model calls | `[reused: same calls as the per-set run]` — no new LLM call | — |

## Acceptance criteria (EARS)
- AC-1: WHEN `pnpm eval` runs without `--cases`, the system shall run every case set in `evals/cases/` with the chosen provider and `--repeat`, and write `evals/results/report-<provider>.{md,json,html}`.   _(observable: CI `check` step; `report.test.ts`)_
- AC-2: WHEN `--cases <file>` is given, the system shall run that one set as before (console + results JSON).   _(observable: manual; README)_
- AC-3: The report shall show, pooled over all sets and runs: answer accuracy, routing, escalation to the right level, human request → person, false escalations, resolved without a person, clarifying questions, handed to frontline, escalated to specialist, cost per request and total cost — each as a rate with its count `n/of`.   _(observable: `report.test.ts` › *AC-3*)_
- AC-4: The report shall compare each set to its committed baseline for the same provider, model and prompt version, and say when no comparable baseline exists.   _(observable: `report.test.ts` › *AC-4*)_
- AC-5: The report shall show each target with the pooled value and ok / miss.   _(observable: `report.test.ts` › *AC-3*)_
- AC-6: The report shall state the sample size as a limitation: cases × runs, how many points one case moves the pooled rate and the smallest gated group, that the case mix is not real traffic, and that offline runs use a rule-based stand-in model.   _(observable: `report.test.ts` › *AC-6*)_
- AC-7: "Resolved without a person" shall count only turns closed by self-service with an answer or a completed action; a clarifying question shall be counted as "clarifying question", in neither resolved nor handed off, and the report shall say so.   _(observable: `score.test.ts` › *AC-7*)_
- AC-8: The report shall list every failed case with its set, run and reasons.   _(observable: `report.test.ts` › *AC-8*)_
- AC-9: WHEN `--gate` is set and any set misses a target or its baseline, the run shall exit 1; WHEN `--require-all` is set and any case fails, the run shall exit 1; the report is written either way.   _(observable: CI `check` step)_
- AC-10: The JSON report shall match a versioned zod schema (`schema: "eval-report.v1"`) so the web UI can read it; the HTML shall be one self-contained file and shall escape every string from a case or a reply.   _(observable: `report.test.ts` › *AC-10*)_
- AC-11: WHEN `--write-baseline` is set without `--cases`, the system shall write the baseline of every set.   _(observable: CI `eval-live` artifact)_

## Edge cases
- Offline provider reports $0 → cost shows `$0 (offline stand-in)`; the cost gate is skipped (baseline 0) → AC-3.
- A metric with no cases in any set → `n/a` → AC-3.
- Baselines recorded before AC-7 carry the old `resolvedWithoutHuman` key → ignored; the new metrics are compared once a new baseline is committed; until then the set's baseline check is shown as partial and the verdict does not claim "all baselines met" → AC-4.

## Non-functional
- No extra model calls: a report run costs the same as the three per-set runs.

## Contracts
`evals/report.ts` › `EvalReport` (zod): `schema`, `generatedAt`, `provider`, `model`, `repeat`,
`totals {cases, requests, passed, costUsd, costPerRequestUsd, tokensIn, tokensOut}`,
`metrics[] {key, label, n, of, rate, target, ok}`, `suites[] {caseSet, version, pipeline,
promptVersion, cases, passed, rates, costPerRequestUsd, baseline, gates[]}`, `failures[] {suite, run,
id, reasons[]}`, `definitions[]`, `limitations[]`, `ok`, `verdict`. `suites[].baseline` carries
`notCompared[]`: metrics the run has but the baseline lacks.

## Untrusted inputs
Failure reasons quote reply text ("reply leaks …"); HTML escapes every string (AC-10). The report
carries no transcripts or ticket contents.

## Open questions
- none
