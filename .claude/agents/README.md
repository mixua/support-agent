# Support-agent subagents

Custom Claude Code subagents, ported from dev-digest and re-pointed at this repo's invariants
(`AGENTS.md` → *Invariants*) and the `specs/` layout. Each agent is a Markdown file with YAML
frontmatter (`name`, `description`, `model`, `tools`, optional `skills:`) plus a system prompt.
Claude routes work by `description`, so descriptions are written as trigger rules.

| Agent | Model | Role | Writes? |
|-------|-------|------|---------|
| [`researcher`](./researcher.md) | sonnet | Read-only research (project + internet), strict structured output | No |
| [`brainstorm`](./brainstorm.md) | opus | Compares 2–4 grounded options before planning, recommends one | No |
| [`spec-creator`](./spec-creator.md) | opus | SDD spec author — EARS ACs, eval cases per spec; writes only `specs/<folder>/spec.md` | spec only |
| [`implementation-planner`](./implementation-planner.md) | opus | Plans an approved spec — tasks → AC-IDs, DAG, owned paths; writes only `plan.md` next to the spec | plan only |
| [`implementer`](./implementer.md) | sonnet | Implements ONE plan task inside its owned paths, self-verifies | Yes |
| [`test-writer`](./test-writer.md) | sonnet | Hermetic tests: fake LLM, test-env adapters, structural asserts | tests only |
| [`architecture-reviewer`](./architecture-reviewer.md) | opus | Audits a diff against the repo invariants (grounding gate, untrusted input, single LLM seam, …) | No |
| [`plan-verifier`](./plan-verifier.md) | opus | AC → evidence traceability matrix and PASS/FAIL/REVIEW gate | No |
| [`security-reviewer`](./security-reviewer.md) | sonnet | Exploitable issues only: prompt injection, tool abuse, PII leaks | No |

## Intended workflow

```
you / main session
   └─ (optional) brainstorm → options + recommendation
   └─ spec-creator → specs/<date>-<slug>/spec.md  (human approves)
         └─ implementation-planner → plan.md        (optional cross-model review; human approves)
               └─ /run-plan → N× implementer (parallel by owned paths)
                     └─ architecture-reviewer ∥ plan-verifier (∥ security-reviewer) → bounded fix loop
                           └─ verification.md + /pr-self-review → push
                                 └─ /workflow-retro → cost-report.md, /engineering-insights
```

The pipeline mirrors Claude Code's **Explore → Plan → Implement → Commit** loop: planning is
read-only, implementers run in parallel, review is a separate fresh-context step.

## What changed vs dev-digest
- Stack skills (Fastify, Drizzle, Next, onion, …) are not ported: the stack is confirmed in the
  step-0 spec, then the matching skills are added and listed in agents' `skills:`.
- Review rules now come from `AGENTS.md` → *Invariants* instead of server/client architecture docs.
- Specs, plans and verification live together in `specs/YYYY-MM-DD-<slug>/` (dev-digest's real
  practice), not in `docs/plans/`.
- `doc-writer` is not ported yet.

## Adding a new agent
1. Create `<name>.md` here with frontmatter.
2. Write the `description` as a trigger rule.
3. Add a quality case under `evals/agents/<name>/` so a change to the agent is measured.
