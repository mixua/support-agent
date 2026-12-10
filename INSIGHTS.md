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

## Session Notes

## Open Questions
