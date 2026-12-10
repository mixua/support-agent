# Plan: Demo web UI and walkthrough (SPEC-2026-12-10-demo-walkthrough)

Single implementer, no new dependency. Static front end (plain HTML/CSS/JS, no build) served by a
`node:http` server that wraps the existing pipeline in one test environment per server process.

## Tasks
| Task | What | Files (owned) | ACs |
|---|---|---|---|
| T1 | Server: static files, JSON API, conversations with server-side history, one eval run at a time, reset, body/input limits, customer-safe turn view | `app/src/web/server.ts`, `app/src/web/api.ts`, `app/package.json` (`web` script) | 1, 2, 7, 8, 9, 10 |
| T2 | Front end: tabs Chat · Frontline queue · Specialist · Evaluation, sample messages, rendering only via `textContent` | `app/web/index.html`, `app/web/app.js`, `app/web/style.css` | 2–6, 9 |
| T3 | Smoke tests over HTTP with the offline stand-in (no model, no network) | `app/src/web/web.test.ts` | 1, 2, 4–10 |
| T4 | Walkthrough script, README, app README, roadmap status, verification | `docs/walkthrough.md`, `README.md`, `app/README.md`, `specs/ROADMAP.md`, `verification.md` | 11 |

DAG: T1 → T2, T1 → T3, (T2, T3) → T4.

## Verification
`pnpm typecheck`, `pnpm test`, manual run in a headless browser (screenshots of the four views),
then architecture-reviewer, security-reviewer and plan-verifier on the diff.
