# Verification — Demo web UI and walkthrough (SPEC-2026-12-10-demo-walkthrough)

- **Verifier:** `plan-verifier` (read-only), passes: 2026-12-10: 10 PASS / 1 PARTIAL (AC-7: after a run
  the page showed the real-model report when one existed) → fixed in `web/app.js` (selects the offline
  report just written) → final: 11 PASS.
- **Reviews:** `architecture-reviewer` PASS (1 minor: `src/web` imports `evals/`; recorded in
  `app/README.md` as the only allowed case). `security-reviewer`: DNS rebinding (no Host/Origin check) →
  fixed: only localhost Host names, cross-origin POSTs refused; `HOST=` beyond localhost now warns;
  unbounded conversations/history → capped (200 conversations, 40 history turns).
- **Branch:** `claude/project-thread-06pag6` (based on the eval-report branch) · spec and plan committed
  before code (`1bba577`).
- **Tests:** 138 passed (11 in `src/web/web.test.ts`, offline stand-in over real HTTP) · typecheck pass.
- **Evals:** unchanged pipeline; offline report from the page: 38/38, all targets and baselines met.
- **Live checks (main session):** headless Chromium at 1440×900 ran the walkthrough path (KB answer,
  password reset, 502 → Technical Support, Priya steps 1–2 → L2), opened the frontline, specialist and
  evaluation views, ran the offline evaluation from the page; no console errors. `Host: evil.example` → 421.

## Matrix AC → task → test → commit

| AC | Task | Test / eval case | Status |
|---|---|---|---|
| 1 | T1 | `web.test.ts` › *AC-1* | PASS |
| 2 | T1, T2 | `web.test.ts` › *AC-2* (KB, order status, bounded history), *Priya* | PASS |
| 3 | T2 | manual (walkthrough run in Chromium) | PASS |
| 4 | T1, T2 | `web.test.ts` › *AC-4*, *Priya* | PASS |
| 5 | T1, T2 | `web.test.ts` › *Priya* (`specialistGaps` empty, findings, timeline) | PASS |
| 6 | T1, T2 | `web.test.ts` › *AC-6, AC-7* (empty state, real-model baselines listed) | PASS |
| 7 | T1, T2 | `web.test.ts` › *AC-6, AC-7* (run → report served and written) | PASS |
| 8 | T1 | `web.test.ts` › *AC-8* | PASS |
| 9 | T1, T2 | `web.test.ts` › *AC-9* (4xx cases, Host/Origin, no HTML sinks in `app.js`, token not exposed) | PASS |
| 10 | T1 | `web.test.ts` › *Priya* (no packet fields in the chat response) | PASS |
| 11 | T4 | review: `docs/walkthrough.md` (0:00–4:50), `README.md` | PASS |
| 12 | T2, T4 | `web.test.ts` › *AC-1* (tab present); review of each claim against `adapters/orders.ts`, `l0/grounding.ts`, `l0/agent.ts`, `l1/`, `l2/investigate.ts`, eval cases | PASS |

## Accepted gaps
- The 409 "one evaluation at a time" guard is checked by review only: the offline run finishes inside
  one request, so two concurrent requests cannot be made to overlap reliably in a test.
- No browser test runs in CI (it would need a browser download in the workflow); the page is covered by
  the HTTP smoke tests plus the manual Chromium run above.
