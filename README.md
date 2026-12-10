# Support Agent demo

A demo for a business audience of how a customer request moves through support levels:

- **L0 · AI self-service** — answers from a knowledge base with citations; resolves a routine
  request (order status, password reset) on its own in a test environment.
- **L1 · Frontline** — classifies, routes to the right queue, hands over to a person with a summary
  and the steps already tried.
- **L2 · Specialist** — receives a complex case with enough context to continue the investigation.
- **Evaluation** — a small, repeatable case set scored for answer accuracy, routing and escalation.

## Status
Scaffold only: the planning process, agents and harness evals are in place; product code starts
with step 0 of [`specs/ROADMAP.md`](specs/ROADMAP.md).

## Where things are
| Path | What |
|---|---|
| [`AGENTS.md`](AGENTS.md) (`CLAUDE.md` → symlink) | Rules for humans and agents: levels, invariants, layout, commands |
| [`specs/`](specs/) | Spec-Driven Development: one folder per feature with spec → plan → verification |
| [`TESTING.md`](TESTING.md) | Testing and evaluation strategy |
| [`.claude/agents/`](.claude/agents/) | spec-creator, implementation-planner, implementer, reviewers, … |
| [`.claude/skills/`](.claude/skills/) | `/run-plan`, `/pr-self-review`, `/engineering-insights`, `/workflow-retro` |
| [`evals/`](evals/) | Harness evals for the agents and skills above |

The process and tooling are ported from the dev-digest project and adapted to this demo.
