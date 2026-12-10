# Verification — <feature> (SPEC-YYYY-MM-DD-<slug>)

- **Verifier:** `plan-verifier` (read-only), passes: <date: N PASS / N PARTIAL / N MISSING> → <fixes> → final
- **Branch:** `<branch>` · spec `<sha>` and plan `<sha>` committed before code.
- **Tests:** <suite: N passed> · typecheck <pass>
- **Evals:** <case set vN: accuracy x/y · routing x/y · escalation x/y · cost $…>
- **Live checks (main session):** <what was run by hand and what was seen>

## Matrix AC → task → test → commit

| AC | Task | Test / eval case | Commit | Status |
|---|---|---|---|---|
| 1 | T1 | `<file>.test.ts` › *<case>* | `<sha>` | PASS |

## Accepted gaps
- <AC or edge case not fully covered, and why it is accepted>
