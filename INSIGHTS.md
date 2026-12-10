# Insights — repository root

Append-only engineering notes (see `.claude/skills/engineering-insights/SKILL.md`). Once modules
exist, each module gets its own `INSIGHTS.md` and this file keeps only cross-cutting notes.

## What Works

## What Doesn't Work

## Codebase Patterns

## Tool & Library Notes

## Recurring Errors & Fixes

- 2026-12-10 (L2): any packet field built from customer text (e.g. the L2 timeline quoting the
  customer) leaks into the *trusted* facts section of the next level's prompt unless that prompt
  renders it as a placeholder. `app/src/l2/prompt.ts` replaces ref-less timeline entries; the
  `l2.test.ts` › *AC-14* delimiter-count assert caught it. Check every new packet field the same way.
- 2026-12-10 (L2 review): any rule that windows fixture data by wall time (`ordersInScope`, 90 days)
  silently breaks the demo and the eval once the fixture dates age out; nothing fails, the case just
  stops escalating. Anchor such windows to `domain.json → asOf` when no clock is injected
  (`app/src/l2/agent.ts` › `scopeNow`).
- 2026-12-10 (eval report): changing what an eval metric counts must change its key, not just its
  formula. `Rates` in `app/evals/score.ts` is a zod object that strips unknown keys, so the old
  `resolvedWithoutHuman` in committed baselines is silently dropped and the new `selfServed` /
  `clarified` default to null (not compared) until a new baseline is committed. Keeping the old key
  would have compared two definitions and made every live run "worse than baseline".
- 2026-12-10 (web demo): the offline stand-in resolves every model call in a microtask, so a whole
  `runSuite` pass finishes inside one HTTP request; two concurrent requests never overlap and a
  "one run at a time" (409) test cannot be made reliable without a slow fake runner
  (`app/src/web/api.ts` › `evalRunning`). Same reason `pnpm eval` offline takes milliseconds.
- 2026-12-10 (web demo): a localhost demo API is readable by any web page through DNS rebinding; CORS
  and the JSON content-type check do not stop it. `app/src/web/api.ts` serves only loopback `Host`
  names unless `HOST` is set; keep that check when adding routes.
- 2026-12-10 (web review): on an escalated ticket `packets.at(-1)` is not the L2 packet: any later
  customer message appends an L1 packet (normal priority, new reason). Views that read priority,
  reason or summary from the last packet silently demote the case; use `specialistPacket(t)` for L2
  tickets (`app/src/web/api.ts` › `currentPacket`, test in `web.test.ts` › Priya case).
- 2026-12-10 (safety review): the only customer-facing text a model writes is the L0 KB answer
  (`app/src/l0/agent.ts`, `kind: "answer"`); order status, reset, sign-in and handover replies are code
  templates (`app/src/l0/replies.ts`). The model's category still picks the queue via `routing.json`, so
  "a prompt cannot change the queue" is false; what holds is priority (`priorityFor`) and L2 escalation
  (needs a finding in the customer's records). Word safety claims to that.
- 2026-12-10 (CI): `eval-live` is `continue-on-error`; a report with every case at L1 `model_error` and
  tokens 0/0 means OpenRouter calls failed (key/credit/outage), not a regression. Do not re-run it to
  "fix" a PR; it spends the key.

- 2026-12-10 (cost): `eval-live` is opt-in (Actions → app → Run workflow, or the `eval-live` PR label)
  and capped by `LLM_BUDGET_USD` (`app/src/llm/select.ts` › `guardFor`, one guard per process). Do not
  put it back on every push: at 2 runs it was ~$0.11 a push on Haiku. Model trials: dispatch with the
  `model` input, 1 run (~$0.005-0.015). `gemini-3.1-flash-lite` meets every gate but always answers
  `l1-gap-seat-transfer` from kb-013 instead of handing off; a stricter L0 rule 2 did not change that.

- 2026-12-10 (L1 topic drift): `ClassifyContext.customerTexts` holds every customer turn. Scoring them
  all at once let earlier order talk outvote a new "error 502" message in one web-demo conversation
  (ticket went to Orders). The offline stand-in now scores the latest message and reads earlier turns,
  newest first, only when it names no topic (`app/src/llm/offline.ts` › `classify`); the real-model
  prompt says the same (`l1-v2`, rules 2-3). Multi-turn cases live in their own set
  (`evals/cases/l1-conversation.v1.json`) so `l1.v1` stays comparable with its live baseline.

## Session Notes

## Open Questions

- 2026-12-10 (review of the L1 topic-drift fix): "latest message wins" in the offline stand-in has a
  known cost: a short follow-up with one incidental keyword re-routes an open ticket, e.g. "Yes, I paid
  for it already. A person please." after a PDF-viewer error goes to Billing, and "Still broken pages"
  after a damaged parcel goes to Technical (`app/src/llm/offline.ts` › `classify`). Keyword thresholds
  only trade this for missed one-keyword topic switches, so it was left as is; the real-model prompt
  (`l1-v2` rule 2) tells the model that a short follow-up continues the topic it refers to. Do not add
  such follow-ups to the offline-gated eval sets.
