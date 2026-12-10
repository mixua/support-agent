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

## Session Notes

## Open Questions
