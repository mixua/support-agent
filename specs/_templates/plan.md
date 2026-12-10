# Implementation Plan: <feature>

Source: `specs/YYYY-MM-DD-<slug>/spec.md` (approved, AC-1..AC-N).

## Overview
<2–3 sentences from the spec>

## Execution mode
multi-agent (parallel) | single-agent (one pass) — <why>

## Requirements (verified)
- R-<group>: AC-1..AC-k · …

## Open questions & recommendations
- Q1 <question> → default: <best guess>
- Rec1 <cheaper / safer approach> (user decides)

## Affected modules & contracts
- <module> — <what changes>
- Contracts: <new / changed, or "none">

## DAG
| Task | Lane | Depends-on | ACs | Named tests |
|---|---|---|---|---|
| T1 contract | shared | none | … | `<file>.test.ts` › *<case>* |

Parallel: {T1} → {T2, T3} → T4.

## Phased tasks

### Phase 1 — <name>
- [ ] **T1 <name> [AC-x, AC-y]**: <concrete action>
  - Module/Type: <module> / <type> · Skills: <…>
  - Owned: `path/a.ts`, `path/b.test.ts`
  - Risk: low | medium | high · Gotchas: <from INSIGHTS.md, or none>
  - Acceptance: <runnable command + expected result>

## Testing strategy
- Unit: `<command>` · Evals: `<command>` · Live check: <what to click / call>

## Risks & mitigations
- <risk> → <mitigation>

## Red-flags check
- [ ] Every AC maps to a task and a named test
- [ ] Dependencies form a DAG
- [ ] (multi-agent) concurrent tasks have disjoint owned paths
- [ ] Every Acceptance is measurable
- [ ] No spec was authored or edited here
