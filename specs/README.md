# specs/ — Spec-Driven Development

Each feature lives in **one folder**: `specs/YYYY-MM-DD-<slug>/`. The files appear in this order,
each committed before the next step starts (so the history shows spec → plan → code):

| File | Written by | Content | Gate before the next step |
|---|---|---|---|
| `spec.md` | `spec-creator` | WHAT/WHY: goals, non-goals, out of scope, inputs & provenance, user stories, EARS acceptance criteria `AC-N` | human approves (`Status: approved`) |
| `plan.md` | `implementation-planner` | HOW: tasks `T-N` → AC-IDs, DAG, owned paths, named tests | optional `cross-model-review.md`; human approves |
| *(code)* | `implementer` ×N via `/run-plan` | one task per implementer, inside its owned paths | `architecture-reviewer` ∥ `plan-verifier` |
| `verification.md` | `plan-verifier` + main session | matrix AC → task → test → commit, plus live checks | all ACs PASS or explicitly accepted |
| `cost-report.md` | main session (`/workflow-retro`) | build cost (tokens per agent role) + runtime cost of one request | — |
| `cross-model-review.md` | a model from another family | review of `plan.md` with an accept/reject decision per finding | — |

Templates: [`_templates/`](./_templates/). Order of planned specs: [`ROADMAP.md`](./ROADMAP.md).

## Rules
- **Spec ID** `SPEC-YYYY-MM-DD-<slug>`; the folder name is the same date + slug.
- **Amend, don't rewrite.** A change after approval is an *amend N* commit to `spec.md`, then to
  `plan.md` (new tasks cite the new ACs), then code, then a re-verification. The commit message says
  which amend it is (`spec(<slug>): amend 2 — …`).
- **Every AC is observable.** If nobody can check it, it is a bug in the spec.
- **No implementation detail in a spec**; no new scope in a plan.
