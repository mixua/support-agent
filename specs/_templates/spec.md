# Spec: <feature>   |   Spec ID: SPEC-YYYY-MM-DD-<slug>   |   Status: draft
Supersedes: none

## Problem & why
<the problem, who has it, why now>

**User:** <customer · L1 agent · L2 specialist · demo presenter>

## Goals / Non-goals
- Goal: <…>
- Non-goal: <product-level choice we deliberately skip>

## Out of scope
- <adjacent level / module / data not touched — one-line reason each>

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| <data the feature reads> | `[reused: <earlier spec>]` · `[deterministic: <source>]` · `[new: <N LLM calls>]` | <behaviour / what is reported missing> |

Model budget (when a model is called): <≤ N input tokens, chars/4>, truncation order: <…>.

## User stories
- US-1: As a <role>, I want <capability>, so that <outcome>.

## Acceptance criteria (EARS)
- AC-1: WHEN <trigger>, the system shall <response>.   _(observable: <test / eval case / live check>)_
- AC-2: IF <unwanted condition>, THEN the system shall <response>.   _(observable: …)_

## Edge cases
- <input/state/failure> → <AC-N, or "accepted: no handling">

## Eval cases this spec adds
| Case id | Level | Input (short) | Expected (queue / level / citations / handoff fields) |
|---|---|---|---|

## Non-functional
<latency, cost per request, privacy (PII in handoff), with concrete thresholds>

## Cross-module interactions
<levels/modules involved (L0 ↔ L1 ↔ L2): what crosses the boundary, the failure contract; Mermaid when non-obvious>

## Contracts
<shapes only: fields, direction, optionality>

## Untrusted inputs
<customer messages, KB content, tool output — how each is treated as data>

## Open questions
- [NEEDS CLARIFICATION: …]
