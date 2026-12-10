# Testing & evaluation strategy

Adapted from dev-digest. Two different questions get two different tools:

- **Tests** (vitest) answer "does the code do what the spec says?" They are hermetic, fast and
  never call a real model.
- **Evals** answer "is the support agent good?" — answer accuracy, routing, escalation. They run a
  fixed case set through the real pipeline and score the result.

## Philosophy — typological, not exhaustive

We do **not** chase line coverage. Each suite covers the *kinds* of things that can break in that
layer — one happy path plus the edge that actually matters — and skips the rest.

- **Test behaviour at the seams**: contracts, the grounding gate, the router, the handoff packet,
  tool adapters.
- **Mock the outside world.** The LLM, the order system, the identity provider and the ticket
  queues are adapters with test doubles. Unit tests are hermetic and key-free.
- **Assert on structure, never on model wording.** With a fake LLM, assert on parsed fields
  (queue, escalate yes/no, cited article ids), not on generated text. No snapshots of model output.
- **A few deterministic end-to-end flows** over the main journeys (L0 resolves · L0 → L1 handoff ·
  L1 → L2 escalation), with a scripted fake model, so the demo path never breaks silently.

If a test wouldn't catch a class of regression we care about, we don't write it.

## Evaluation — three metrics, scored by code first

| Metric | Case expectation | Scored by |
|---|---|---|
| Answer accuracy (L0) | `must_cite: [kb ids]`, `must_contain` facts, `must_not_answer` for out-of-KB questions | code (citations, substrings); model judge only for paraphrase, with a verbatim evidence quote |
| Routing (L1) | `expected_queue` | code (exact match) |
| Escalation | `expected_level: L0 \| L1 \| L2`, `handoff_must_include: [...]` | code (level + required packet fields) |

Rules carried over from dev-digest:
- **Cheap tier first.** A deterministic check runs before any judge; if it fails, the judge is
  skipped.
- **Frozen inputs, versioned case set.** Each run records the case-set version, model, prompt
  version and cost, so two runs can be compared and a dataset change is never read as a model change.
- **Human decisions become cases.** A handoff an operator marks "correct" or "unnecessary" can be
  turned into a regression case (`must_escalate` / `must_not_escalate`).
- **Repeat for stability.** Model-backed cases are run N times; report the pass rate, not one roll.

The product eval suite is specified in its own spec (see `specs/ROADMAP.md`). The `evals/` folder
at the repo root is a different plane: it evaluates this repo's `.claude/` skills and agents.

## CI

One workflow per package, path-filtered (`.github/workflows/`). Typecheck + unit tests block the
PR; model-backed evals run only when a key is configured and the workflow tier is informational.
