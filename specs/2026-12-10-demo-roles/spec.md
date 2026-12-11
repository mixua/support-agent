# Spec: Demo roles — who sees what   |   Spec ID: SPEC-2026-12-10-demo-roles   |   Status: approved
Supersedes: none · Amends the API of `2026-12-10-demo-walkthrough` (chat identity, ticket views). Requested
by the owner on 2026-12-10 so a business audience sees *who sees what*, enforced on the server.

## Problem & why
The web demo shows every view to everyone and takes the customer id from the browser. A business
audience asks "who can see the payment records?" and the demo cannot answer with something real.

**User:** demo presenter, client stakeholder.

## Goals / Non-goals
- Goal: four roles (anonymous visitor, customer, frontline agent, specialist) with server-side
  projections, a role bar, locked tabs and a "Who sees what" matrix.
- Non-goal: a real login. The role picker is a **demo stand-in; in production this is your SSO**. A
  session is a random token for a role, with no password.
- Non-goal: persistence (sessions live in memory and survive `/api/reset`, not a restart).

## Acceptance criteria (EARS)
- AC-1: WHEN the browser posts `/api/session {role, customerId?}` (a customer needs a known id, others
  none), the system shall return `{token, role, roleName, customerId, label, sees, hides, views}`; the token is random,
  held in a bounded map (200, oldest dropped), and sent as `X-Demo-Session`.   _(observable: `web.test.ts` › *roles*)_
- AC-2: Every `/api/*` route except `GET /api/info` and `POST /api/session` shall need a valid session
  (missing or unknown → 401) and pass one role → route table, deny by default (→ 403
  `"<Role> can't see <thing>"`).   _(observable: `web.test.ts` › *endpoint matrix*)_
- AC-3: The chat identity comes from the session only; a `customerId` in the body is refused (400);
  staff cannot chat (403).   _(observable: `web.test.ts` › *impersonate*)_
- AC-4: A customer's `GET /api/my` shall list only their own orders (id, items, status, updatedAt) and
  requests (id, "With our <queue>" / "With a specialist", dates): no priority, summary, packet or notes.   _(observable: `web.test.ts` › *customer /api/my*)_
- AC-5: The frontline shall see every ticket from its L1 → person packet (on an escalated ticket, the one before the escalation), the conversation and L0/L1 history, plus
  a flag that an escalated ticket is with the specialist team; nothing from the L2 package (investigation,
  L2 evidence, summary, priority reason, brief) and no L2 event notes beyond a generic "moved to <queue>".   _(observable: `web.test.ts` › *frontline*)_
- AC-6: The specialist shall see only L2 tickets with the full packet; an L1 ticket id → 404 "not in your queue".   _(observable: `web.test.ts` › *specialist*)_
- AC-7: `/api/activity` shall return only the caller's own self-service and ticket-opened audit entries (customer id, or none for an
  anonymous visitor) and the mails that caller triggered or that are addressed to the signed-in customer;
  staff → 403. Eval, reset and the Safety page are open to every session.   _(observable: `web.test.ts` › *activity*)_
- AC-8: The page shall show the role picker in the header, a role bar (sees / doesn't see, from the
  session response), all five tabs with the role-bound ones dimmed with 🔒 and opening a card with the
  server's real 403 line and a switch button, per-identity conversations kept in memory across role
  switches, a "My account" panel for customers, and a "Who sees what" matrix on the Safety tab.   _(observable: manual, `docs/walkthrough.md`)_

## Edge cases
- Server restarted or session dropped → 401 → the page signs in again as the same role and retries once.
- Reset demo → tickets, audit, mailbox and conversations go; sessions stay.

## Contracts
`POST /api/session`, `GET /api/my`, `GET /api/view/{chat|queue|specialist}` (200 or the role's 403, used for
the lock card); `POST /api/chat {conversationId, message}`; `GET /api/tickets[/:id]` projected by role;
`GET /api/info` adds `access` (the matrix).

## Not enforced / limits
- No authentication: anyone who can reach the server can open any role. The "Behind the scenes" panel is a
  demo-only view of the test-environment audit log (tool names such as `order_status`), scoped to the caller.
