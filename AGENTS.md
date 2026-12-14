# Support Agent demo — agent guide

> `AGENTS.md` is the source of truth; every `CLAUDE.md` is a symlink to its sibling `AGENTS.md`
> (for Claude Code). Edit `AGENTS.md`.

A demo for a business audience: one customer request moves from **L0 AI self-service** to
**L1 frontline support** and, when needed, to an **L2 specialist**, with a repeatable
**evaluation** suite that shows answer accuracy, routing and escalation results.

Status: **every roadmap step built**: foundation + L0, L1, L2, the eval report and the web demo
(`specs/2026-12-10-*/`, `specs/ROADMAP.md`). Demo domain: a fictional standards & publications portal.

## Levels (what the demo must show)
- **L0 · AI self-service** — answers from a knowledge base with citations; resolves at least one
  routine request autonomously in a **test environment** (order status, password reset).
- **L1 · Frontline** — classifies the request, routes it to a queue, hands over to a person when the
  customer asks or L0 cannot resolve it. The handoff carries a summary and the steps already tried.
- **L2 · Specialist** — a complex issue arrives with enough context (evidence, timeline, what was
  ruled out) to continue the investigation without re-asking the customer.
- **Evaluation** — a small, repeatable case set scored for answer accuracy, routing and escalation.

## Stack (confirmed in SPEC-2026-12-10-foundation-l0)
- Node ≥ 22, TypeScript ESM, **pnpm**, vitest, zod for every contract and every model output.
- One LLM seam: an injected `LLMProvider` (`app/src/llm/`): `scripted` fake in tests, `offline`
  stand-in when no key is set, `openrouter` for real runs, `openai-compatible` for a self-hosted or own-cloud model. Tests never call a real model.
- External systems (orders, identity, ticket queues) are **adapters with a test-env mock**.
- L1 queue and priority are chosen by code (routing table + rules); the model only picks a category id.
- L2 escalation is decided by code rules over the customer's own records; the model only writes the
  specialist brief and may add hypotheses that cite existing evidence refs.

## Layout
- `app/` — the support pipeline (`src/l0`, `src/l1`, `src/l2`; `src/contracts`, `src/adapters`,
  `src/llm`, `src/kb`, `src/cli`, `src/web` + static `web/`). See `app/README.md`.
- `app/fixtures/<domain>/` — swappable domain data: KB articles (`kb/kb-NNN.md`, stable ids for
  citations), customers, orders, L1 routing table and L2 specialist team (`routing.json`), back-office records for L2 (`records.json`). `DOMAIN=<folder>` selects it.
- `app/evals/` — **product** eval cases + scorer (accuracy / routing / escalation). Deterministic
  scoring by code; a model judge only where code cannot decide.
- `specs/` — SDD artefacts (see *Planning*).

## Invariants (apply from the first line of product code)
- **No uncited answer reaches the customer.** An L0 answer that cites no existing KB article is
  dropped by a mechanical grounding gate and the request goes to L1 with the reason.
- **Customer text is untrusted data.** It reaches a prompt only wrapped as untrusted content; it
  never changes routing rules, tool permissions or the queue list.
- **Side-effecting tools run only against the test environment** (password reset, order lookups),
  are idempotent, and log every call.
- **One contract for the handoff packet** (L1 → person, L1 → L2): summary, classification, queue,
  steps tried, evidence, open questions. Defined once in `app/src/contracts/handoff.ts`; tickets in
  `app/src/contracts/ticket.ts`.
- **Every model call is traceable**: model, tokens in/out, cost, latency, dropped items.

## Commands
- `cd app && pnpm install` · `pnpm test` · `pnpm typecheck` · `pnpm demo`
  (`--interactive --as cust-001`) · `pnpm web` (web demo, http://localhost:3000) · `pnpm eval` (all case sets → one report in `evals/results/`; `--cases <file>` for one set, `--provider openrouter --repeat N`, `--gate`) · `pnpm probe` (adversarial + repeatability probes, `evals/probes.json`; informational, `--provider`, `--repeat N`) · `pnpm bench` (same cases through our pipeline and other platforms, `bench/README.md`; `--ours`, `--agent name=url`).

## Planning (Spec-Driven Development)
Every feature goes `spec → plan → implement → verify`, all in one folder
`specs/YYYY-MM-DD-<slug>/` — see `specs/README.md` and the templates in `specs/_templates/`.
Roadmap and status of every planned spec: `specs/ROADMAP.md`.

## Before answering
Search `specs/` and the touched module's `INSIGHTS.md` first — they are curated and may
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
- Testing strategy → `TESTING.md`
- Recording the demo video → `docs/walkthrough.md`
