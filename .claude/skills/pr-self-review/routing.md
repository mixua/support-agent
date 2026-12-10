# Routing — diff scope + file→skill map

How the orchestrator decides *what* to review and *which skills* to apply. Read together with
[SKILL.md](SKILL.md) (procedure) and [gate.md](gate.md) (the gate).

## 1. Diff scope

```
BASE="$(git merge-base origin/main HEAD)"
```

"All open changes" = everything not yet on `main`, including the working tree:

| Source | Command |
|--------|---------|
| Committed-not-merged + staged + unstaged | `git diff "$BASE"` |
| Untracked files | `git ls-files --others --exclude-standard` |

**Review added/modified lines only.** Do not flag pre-existing problems on lines the diff
doesn't touch — even inside a changed file. A self-review must never block a PR for legacy
code the author didn't write. Use the hunk ranges from `git diff "$BASE"` to bound findings.

### Always skip
- `node_modules/`, `dist/`, lockfiles (`pnpm-lock.yaml`, `*-lock.json`).
- Pure docs: `*.md` / `*.json` with no executable code — except `kb/**` (the content bucket
  checks it) and `specs/**` (not reviewed here; `plan-verifier` owns traceability).

## 2. Buckets

| Bucket | Path globs |
|--------|-----------|
| **Pipeline** | `app/src/**/*.ts` |
| **Content** | `kb/**` |
| **Eval** | `app/evals/**`, `evals/**` |
| **Tests** | `**/*.test.ts`, `**/*.it.test.ts` (style only, never blocks) |

## 3. Rule map

### Pipeline bucket
- `architecture-reviewer` rules — grounding gate, untrusted-input wrapping, single LLM seam,
  test-env side effects, single handoff contract, traceable model calls, level boundaries.
- `security-reviewer` threat model — prompt injection, tool authorization, PII, secrets.
- Stack skills (TypeScript, zod, …) once the step-0 spec adds them to `.claude/skills/`.

### Content bucket
- Every KB article has a stable id that citations can resolve.
- No secrets, real customer data or internal-only URLs in articles.

### Eval bucket
- Every case has an id, a level, and a deterministic expectation (queue / level / citations /
  handoff fields); a model judge is used only where code cannot decide.
- A changed case bumps the case-set version (runs on different sets are not comparable).

### Always feed
- The touched module's `INSIGHTS.md` (root `INSIGHTS.md` while modules have none).

## 4. Handoff-contract drift check (project-specific CRITICAL)

The handoff / escalation packet has **one** contract in `app/src/contracts/`. If the diff
declares another shape for it (a local type or zod schema with the same fields), or builds a packet
that omits a required field (summary, classification, queue, steps tried, evidence), that is a
CRITICAL: L1 and L2 would read different shapes. Grep the diff for local declarations of the
packet fields and compare them with the contract.
