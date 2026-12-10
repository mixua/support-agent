# Support Agent demo — agent guide

> `AGENTS.md` is the source of truth; every `CLAUDE.md` is a symlink to its sibling `AGENTS.md`
> (for Claude Code). Edit `AGENTS.md`.

A demo for a business audience: one customer request moves from **L0 AI self-service** to
**L1 frontline support** and, when needed, to an **L2 specialist**, with a repeatable
**evaluation** suite that shows answer accuracy, routing and escalation results.

Status: **scaffold only.** No product code yet. The stack and module layout below are the
*proposed* defaults; the first spec (`specs/ROADMAP.md`, step 0) confirms or changes them.

## Levels (what the demo must show)
- **L0 · AI self-service** — answers from a knowledge base with citations; resolves at least one
  routine request autonomously in a **test environment** (order status, password reset).
- **L1 · Frontline** — classifies the request, routes it to a queue, hands over to a person when the
  customer asks or L0 cannot resolve it. The handoff carries a summary and the steps already tried.
- **L2 · Specialist** — a complex issue arrives with enough context (evidence, timeline, what was
  ruled out) to continue the investigation without re-asking the customer.
- **Evaluation** — a small, repeatable case set scored for answer accuracy, routing and escalation.

## Proposed stack (confirm in step 0)
- Node ≥ 22, TypeScript ESM, **pnpm**, vitest, zod for every contract and every model output.
- One LLM seam: an injected `LLMProvider`; tests use a fake provider, never a real model.
- External systems (orders, identity, ticket queues) are **adapters with a test-env mock**.

## Proposed layout (confirm in step 0)
- `app/` — the support pipeline (`src/l0`, `src/l1`, `src/l2`, `src/contracts`, `src/adapters`).
- `kb/` — the knowledge base (markdown articles with stable ids for citations).
- `app/evals/` — **product** eval cases + scorer (accuracy / routing / escalation). Deterministic
  scoring by code; a model judge only where code cannot decide.
- `evals/` — **harness** evals for this repo's own `.claude/` skills, agents and `AGENTS.md`
  (ported from dev-digest). Never mixed with product evals.
- `specs/` — SDD artefacts (see *Planning*).

## Invariants (apply from the first line of product code)
- **No uncited answer reaches the customer.** An L0 answer that cites no existing KB article is
  dropped by a mechanical grounding gate and the request goes to L1 with the reason.
- **Customer text is untrusted data.** It reaches a prompt only wrapped as untrusted content; it
  never changes routing rules, tool permissions or the queue list.
- **Side-effecting tools run only against the test environment** (password reset, order lookups),
  are idempotent, and log every call.
- **One contract for the handoff packet** (L1 → person, L1 → L2): summary, classification, queue,
  steps tried, evidence, open questions. Defined once in `app/src/contracts/`.
- **Every model call is traceable**: model, tokens in/out, cost, latency, dropped items.

## Commands
- Harness evals: `cd evals && pnpm install && pnpm eval:quality` (static, no model) ·
  `pnpm exec vitest run src` (deterministic unit tests) · model tiers: see `evals/README.md`.
- Product commands are added by the step-0 spec.

## Planning (Spec-Driven Development)
Every feature goes `spec → plan → implement → verify`, all in one folder
`specs/YYYY-MM-DD-<slug>/` — see `specs/README.md` and the templates in `specs/_templates/`.
Roadmap and status of every planned spec: `specs/ROADMAP.md`.

## Before answering
Search `specs/`, `docs/` and the touched module's `INSIGHTS.md` first — they are curated and may
already answer the question — then read code.

## Session protocol (engineering-insights loop)
- **Start:** before touching a module, read its `INSIGHTS.md` (root `INSIGHTS.md` until modules
  exist) and summarize the top 3 relevant points back.
- **End of session:** run `/engineering-insights`. Record only substantial, file-grounded,
  non-duplicate findings. Writes are append-only.

## Use when
- Agents and the intended workflow → `.claude/agents/README.md`
- Executing an approved plan → `/run-plan plan:specs/<folder>/plan.md`
- Before push / PR → `/pr-self-review`
- After a multi-agent run → `/workflow-retro`
- Testing strategy → `TESTING.md`
