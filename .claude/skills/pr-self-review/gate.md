# Gate — checks, severity, state, escape hatch

The logic that turns findings into a PASS/BLOCKED verdict. Read with [SKILL.md](SKILL.md)
(procedure) and [routing.md](routing.md) (scope + skill map).

## 1. Deterministic gates (run before any LLM pass)

Cheapest, highest-signal, no tokens. Run **per package that has changed files**, in this
order; the first non-zero exit → **BLOCKED**, skip the rest.

| Order | Gate | Command (per package) | Condition |
|-------|------|------------------------|-----------|
| 1 | Typecheck | `pnpm run typecheck` | always (every package defines it) |
| 2 | Lint | `pnpm run lint` | **only if** the package defines a `lint` script |
| 3 | Arch graph | `pnpm run depcruise` (in `app/`) | **only if** `app/.dependency-cruiser.cjs` exists |
| 4 | Tests | `pnpm run test` | always |

Notes for this repo (verify before relying on them — scripts change):
- Packages: `app/` (after step 0) and `evals/`. Use `pnpm` in both. `evals/` has no `test`
  script: run `pnpm exec vitest run src` there (deterministic tests only, no model).
- No package defines `lint` yet → step 2 is skipped. If one is added, it runs automatically.
- `depcruise` is not wired; once a dependency-cruiser config exists, it can enforce the
  level-boundaries rule for free.

## 2. Severity scale (normalize every skill onto this)

| Level | Means | Effect |
|-------|-------|--------|
| **CRITICAL** | Bug, broken contract, or architecture violation | **Blocks** (after verification) |
| **HIGH** | Perf / scaling / maintainability risk | Warn |
| **MEDIUM** | DX / style | Warn |

Map the source reviewers' own scales:
- `architecture-reviewer` critical → CRITICAL; high → HIGH; medium/low → MEDIUM.
- `security-reviewer` CRITICAL/HIGH → CRITICAL; MEDIUM → HIGH; LOW → MEDIUM.

## 3. Closed CRITICAL catalog (only these block)

The gate is predictable on purpose: a finding blocks **only** if it matches this list.
Anything else is at most HIGH, no matter how a skill labels it.

**Pipeline**
- An uncited L0 answer can reach the customer (grounding gate bypassed).
- Customer text, KB content or tool output reaches a prompt unwrapped, or can change routing,
  queue lists or tool permissions.
- A side-effecting tool can run outside the test environment or on another customer's account.
- A model is called outside the injected `LLMProvider`, or model output is used without a parse.
- Handoff-contract drift ([routing.md](routing.md) §4).

**Eval**
- A case without a deterministic expectation, or a changed case set without a version bump.

**Both**
- A type error or failing test surfaced by §1 (already blocks deterministically).
- Secret / credential committed in the diff.

## 4. Adversarial verification (no false-positive blocks)

Before any CRITICAL blocks, run **one skeptic pass**: "Try to refute this finding. Is the
input really attacker-controlled / is this really on a changed line / does this really violate
the rule? Default to refuted if uncertain." A CRITICAL that survives → blocks. One that is
refuted → **downgraded to HIGH and reported as downgraded** (never dropped silently). One bad
block trains the team to bypass the gate, so this step is mandatory.

## 5. Suppression (acknowledged findings)

A finding is dropped if the **same line** carries:

```ts
// pr-self-review-ignore: <reason>
```

The reason is required and is echoed in the report ("3 findings suppressed"), so suppressions
stay visible and auditable rather than silent.

## 6. State file + escape hatch

### State — `.pr-self-review.json` (repo root, git-ignored)
Written at the end of every run; read by the `PreToolUse` hook.

```jsonc
{
  "verdict": "PASS",                 // or "BLOCKED"
  "diffHash": "<scripts/diff-hash.sh output>",
  "base": "origin/main",
  "headSha": "<git rev-parse HEAD>",
  "criticalCount": 0,
  "highCount": 2,
  "suppressedCount": 1,
  "ranAt": "<ISO-8601>",
  "findings": [ { "file": "", "line": 0, "severity": "", "skill": "", "issue": "", "fix": "" } ]
}
```

The hook recomputes the diff hash with the **same script** and compares: a missing file, a
`BLOCKED` verdict, or a hash mismatch (the diff moved since the review) all deny the push.

### Escape hatch (documented, audited)
Every blocking gate needs a way out or it gets deleted:
- `PR_SELF_REVIEW_OVERRIDE="why"` — the hook allows the command and logs the reason to stderr.
- `git push --no-verify` — bypasses git's own hooks (the Claude `PreToolUse` hook still runs;
  use the env var for that path).

Use sparingly — for genuine hotfixes — and put the reason in the PR description.
