# Spec: Demo web UI and walkthrough   |   Spec ID: SPEC-2026-12-10-demo-walkthrough   |   Status: approved
Supersedes: none · Roadmap step 5 (`demo-walkthrough`). Criteria approved by the owner on 2026-12-10
(`specs/ROADMAP.md`: "starts with one command from the README; a short walkthrough video"). The owner
asked on 2026-12-10 for a simple web chat at this step.

## Problem & why
L0, L1, L2 and the eval report run from a terminal. A business audience needs to *see* one request
move from self-service to a person and to a specialist, and the evaluation numbers, in a browser,
without installing a key or reading JSON. The presenter needs a short script for a 3–5 minute video.

**User:** demo presenter, client stakeholder watching the video.

## Goals / Non-goals
- Goal: one command (`pnpm web`) starts a local web app with five views: customer chat, frontline
  queue (L1), specialist case (L2), safety (AC-12), evaluation.
- Goal: works without an API key (offline stand-in); with `OPENROUTER_API_KEY` it uses the real model.
- Goal: `docs/walkthrough.md`, a timed script for a 3–5 minute video.
- Non-goal: a production UI, accounts, persistence, agent actions on tickets (assign, reply, resolve).
- Non-goal: a front-end framework or build step.

## Out of scope
- Pipeline behaviour (L0/L1/L2) and scoring: reused unchanged.
- Running a real-model evaluation from the browser (it costs money): the CLI does it; the page shows
  the latest report on disk and the committed real-model baselines.

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Pipeline `createSupport()` | `[reused: foundation-l0, l1, l2]` | — |
| Eval report `evals/results/report-<provider>.json` (`eval-report.v1`) | `[reused: eval-report]` | page offers "Run evaluation (offline)" |
| Baselines `evals/baselines/*.json` | `[reused: eval-report]` | section hidden |
| Model calls | `[reused]` — the same calls as `pnpm demo`; the eval button runs offline only (no cost) | — |

## User stories
- US-1: As a presenter, I want to chat as a test customer and see which level handled each message,
  so that the audience sees self-service, handover and escalation happen.
- US-2: As a presenter, I want to open the ticket the chat created as the frontline agent and as the
  specialist sees it, so that the audience sees the context that travels with the case.
- US-3: As a stakeholder, I want one page with accuracy, routing, escalation, false escalations,
  share resolved without a person and cost per request, with their targets and limitations.

## Acceptance criteria (EARS)
- AC-1: WHEN `pnpm web` runs in `app/`, the system shall serve the demo at `http://localhost:3000`
  (`PORT` overrides), bound to `127.0.0.1` unless `HOST` is set, using the offline stand-in without a
  key and OpenRouter with `OPENROUTER_API_KEY`; the header shows the model in use.   _(observable: `web.test.ts` › *AC-1*)_
- AC-2: WHEN the customer sends a message in the chat, the system shall run it through the
  L0 → L1 → L2 pipeline with the conversation's history kept on the server, and show the reply, the
  level that handled it (self-service answer, action, clarifying question, frontline, specialist),
  the KB citations as links to the article, the test-env tool used, the ticket reference and the AI
  cost of the turn.   _(observable: `web.test.ts` › *AC-2*)_
- AC-3: The chat shall let the presenter pick a test customer or anonymous, start a new
  conversation, and send one-click sample messages for each path (KB question, order status,
  password reset, ask for a person, the L2 double-charge case).   _(observable: manual, walkthrough)_
- AC-4: The frontline view shall list every open ticket of this session by queue, and for a selected
  ticket show the L1 packet: customer (masked e-mail), category, queue, priority, reason, summary,
  steps tried, evidence refs, open questions, transcript and AI cost.   _(observable: `web.test.ts` › *AC-4*)_
- AC-5: The specialist view shall show, for an L2 ticket, the investigation: findings, timeline,
  evidence with excerpts, ruled-out causes, hypotheses (rules / AI), next steps, internal open
  questions, the AI brief and the required-fields check (`specialistPacketGaps`), plus the packet
  history L0 → L1 → L2.   _(observable: `web.test.ts` › *AC-5*)_
- AC-6: The evaluation view shall render the latest `eval-report.v1` JSON on disk (real model first,
  else offline): verdict, metrics with n/of, rate, target and ok/miss, cost per request, per-set
  results, failures, definitions and limitations; and the committed real-model baselines.   _(observable: `web.test.ts` › *AC-6*)_
- AC-7: WHEN the presenter clicks "Run evaluation (offline)", the system shall run every case set on
  the offline stand-in, write `evals/results/report-offline.{json,md,html}` as `pnpm eval` does, and
  show it.   _(observable: `web.test.ts` › *AC-7*)_
- AC-8: "Reset demo" shall start a fresh test environment (no tickets, empty audit log and mailbox).   _(observable: `web.test.ts` › *AC-8*)_
- AC-9: The UI shall render every string from a customer, a model or a fixture as text (no HTML
  injection), and the API shall reject bodies over 16 KB, unknown customers, empty messages and messages over 2,000
  characters with 4xx.   _(observable: `web.test.ts` › *AC-9*; code review of `web/app.js`)_
- AC-10: The chat view shall never show the AI brief, internal open questions or evidence excerpts
  (those are for staff views only; L2 AC-11).   _(observable: `web.test.ts` › *AC-10*)_
- AC-11: `docs/walkthrough.md` shall script a 3–5 minute video that follows one request from L0 to
  L1 to L2 and ends on the evaluation page; README states the one command.   _(observable: review)_
- AC-12: The demo shall have a static "How it stays safe" view and `docs/walkthrough.md` a 30–45 s
  beat and talking points that state the guardrails (customer scoping, citation gate, rule-owned
  routing and escalation, secrets kept out, untrusted input, test env) and when a person steps in;
  every statement shall match the code, and what is not built shall be labelled as such. Added
  2026-12-10 at the owner's request.   _(observable: `web.test.ts` › *AC-1*; review)_

## Edge cases
- No report on disk → eval view shows the run button → AC-6, AC-7.
- Two clicks on "Run evaluation" → one run at a time, the second gets 409 → AC-7.
- Pipeline throws → 500 with a short message; chat shows it → AC-2.
- Customer switched mid-conversation → new conversation id → AC-3.

## Non-functional
- No new runtime dependency (node:http, static files). Page usable on a 1280×720 screen recording.
- Local only by default (`127.0.0.1`); all data is synthetic test-env data.

## Cross-module interactions
Browser → `src/web/server.ts` (JSON API) → `createSupport().pipeline` (L0 → L1 → L2) and
`tickets` / `audit` / `identity.outbox` of the same test environment; eval → `evals/suite.ts`
`runSuite` + `evals/report.ts` `buildReport`.

## Contracts
(Sessions, the chat identity and the staff projections were amended by `2026-12-10-demo-roles`.)
`GET /api/info`, `POST /api/chat {conversationId, customerId|null, message}` → `{turn}` (customer-safe
view + level + ticket ref + cost), `GET /api/tickets`, `GET /api/tickets/:id`, `GET /api/kb/:id`,
`GET /api/activity` (audit log, masked mailbox), `GET /api/eval`, `POST /api/eval/run`,
`POST /api/reset`.

## Untrusted inputs
Customer messages go only into the pipeline (which wraps them as untrusted); the server never echoes
them into HTML; the client renders with `textContent`. History is kept server-side so the browser
cannot forge assistant turns.

## Open questions
- None.
