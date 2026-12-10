# Support Agent demo

A demo for a business audience of how a customer request moves through support levels:

- **L0 · AI self-service** — answers from a knowledge base with citations; resolves a routine
  request (order status, password reset) on its own in a test environment.
- **L1 · Frontline** — classifies, routes to the right queue, hands over to a person with a summary
  and the steps already tried.
- **L2 · Specialist** — receives a complex case with enough context to continue the investigation.
- **Evaluation** — a small, repeatable case set scored for answer accuracy, routing and escalation.

## Run the demo
Needs Node ≥ 22 and pnpm. No API key needed: without one the demo uses an offline stand-in model.

```bash
cd app && pnpm install && pnpm web      # → open http://localhost:3000
```

Five views: **customer chat** (L0 answers with sources, order status, password reset; L1 handover;
L2 escalation), **frontline queue** (L1 tickets with summary and steps tried), **specialist** (the L2
case package), **safety** (guardrails and when a person steps in) and **evaluation** (accuracy, routing, escalation, cost per request). The video script
is [`docs/walkthrough.md`](docs/walkthrough.md).

With a real model: `OPENROUTER_API_KEY=… pnpm web` (default `google/gemini-3.1-flash-lite`, override
with `LLM_MODEL`). In a terminal instead: `pnpm demo` (scripted scenarios) or
`pnpm demo --interactive --as cust-001`. Evaluation report: `pnpm eval`. More in
[`app/README.md`](app/README.md).

## Status
Built: foundation + L0, L1, L2, the evaluation report and the web demo with its walkthrough — every
step of [`specs/ROADMAP.md`](specs/ROADMAP.md).

## Where things are
| Path | What |
|---|---|
| [`app/`](app/) | The support pipeline, domain fixtures, product evals and the web demo (`app/web/`) |
| [`docs/walkthrough.md`](docs/walkthrough.md) | Script for the 3–5 minute demo video |
| [`AGENTS.md`](AGENTS.md) (`CLAUDE.md` → symlink) | Rules for humans and agents: levels, invariants, layout, commands |
| [`specs/`](specs/) | Spec-Driven Development: one folder per feature with spec → plan → verification |
| [`TESTING.md`](TESTING.md) | Testing and evaluation strategy |
| [`.claude/agents/`](.claude/agents/) | spec-creator, implementation-planner, implementer, reviewers, … |
| [`.claude/skills/`](.claude/skills/) | `/run-plan`, `/pr-self-review`, `/engineering-insights` |

The process and tooling are ported from the dev-digest project and adapted to this demo.
