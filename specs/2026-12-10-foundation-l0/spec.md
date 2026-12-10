# Spec: Foundation + L0 AI self-service   |   Spec ID: SPEC-2026-12-10-foundation-l0   |   Status: draft (in review in the PR)
Supersedes: none · Covers ROADMAP steps 0 (`foundation`) and 1 (`l0-self-service`).

Assumptions: the working assumptions below were confirmed by the project owner on 2026-12-10
(domain: fictional standards & publications portal; CLI first, web UI at step 5; OpenRouter).

## Problem & why
The client wants to see, in a business demo, a customer request that is resolved by AI where it
safely can be, and handed to people with full context where it cannot. Nothing exists yet. This
spec delivers the first level (L0 self-service) plus the shared pieces every later level reuses:
the domain fixtures, the model seam, the test-environment systems and the handoff contract.

**User:** customer of the portal · demo presenter · (later) L1 agent and L2 specialist, who
receive the handoff packet defined here.

## Goals / Non-goals
- Goal: a customer question about the portal is answered from a knowledge base, and every answer
  names the articles it is based on.
- Goal: two routine requests are completed end-to-end with no person involved, against a test
  environment: **order status** and **password reset**.
- Goal: when L0 cannot answer from the KB, or the customer asks for a person, L0 stops and
  produces a **handoff packet** that a person (or L1) can act on without re-asking the customer.
- Goal: the demo runs with no API key (an offline stand-in model) and with a real model via
  OpenRouter, selected by configuration.
- Goal: a versioned L0 eval case set that scores answer accuracy and escalation, repeatable.
- Non-goal: a polished conversational UI (a CLI is enough for this step).
- Non-goal: multilingual support; demo content is English.
- Non-goal: vector search; the KB is small, keyword retrieval is enough for ~15 articles.

## Out of scope
- L1 classification into queues, queue assignment, human agent console — ROADMAP step 2.
- L2 investigation and specialist view — step 3. Only the shared contract is defined here.
- Business-facing eval report and run-to-run comparison UI — step 4/5.
- Real identity, order or e-mail systems — the demo only ever talks to the test environment.

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| KB articles (~15, stable ids) | `[deterministic: domain fixtures]` | system refuses to start, names the missing folder |
| Test customers, orders | `[deterministic: domain fixtures]` | system refuses to start |
| Customer message (+ last turns) | `[untrusted: customer]` | empty message → clarify reply, no model call |
| Signed-in customer id | `[deterministic: demo session]` | anonymous: KB answers and password reset work; order status asks to sign in |
| Answer / intent / tool choice | `[new: 1 LLM call per customer turn]` | model error or invalid output → handoff (`model_error`) |
| Tool results (order, reset) | `[deterministic: test-env adapters]` | tool failure → handoff (`tool_failure`) |

Model budget: ≤ 6,000 input tokens per call (chars/4). Truncation order: older conversation turns
first, then lower-ranked KB articles; the customer's current message is never truncated below 2,000
characters.

## User stories
- US-1: As a customer, I want an answer to a how-to or policy question, with the article it comes
  from, so that I can trust it and read more.
- US-2: As a signed-in customer, I want to know where my order is, so that I don't wait for a person.
- US-3: As a customer who cannot sign in, I want to reset my password myself.
- US-4: As a customer, I want to reach a person whenever I ask for one.
- US-5: As a person taking over, I want a packet with a summary, what was already tried and the
  evidence, so that I don't re-ask the customer.
- US-6: As the demo presenter, I want to run the demo and its eval set with one command each, with
  or without an API key, and see accuracy, escalation and cost.
- US-7: As the client, I want to swap the domain (articles, customers, orders) without code changes.

## Acceptance criteria (EARS)

### Knowledge-base answers
- AC-1: WHEN a customer asks a question that the KB covers, the system shall reply with an answer
  and a non-empty list of cited KB article ids, each of which exists in the KB.   _(observable: eval cases `l0-kb-*`; unit test)_
- AC-2: IF the model's answer cites no article, or cites only ids that were not supplied to it,
  THEN the system shall not show that answer and shall produce a handoff with reason
  `no_grounded_answer`.   _(observable: unit test with a fake model citing `kb-999`)_
- AC-3: WHEN the model's answer cites a mix of supplied and unsupplied ids, the system shall drop
  the unsupplied ids, keep the answer, and record the dropped ids in the trace.   _(observable: unit test)_
- AC-4: WHEN the question is outside the KB (the model reports no answer), the system shall
  produce a handoff with reason `no_grounded_answer` and shall not invent an answer.   _(observable: eval case `l0-gap-*`)_

### Routine requests (test environment)
- AC-5: WHEN a signed-in customer asks about an order they own, the system shall reply with that
  order's status, its last update date and, when shipped, the carrier and tracking number, taken
  from the order system and not from the model's text.   _(observable: eval `l0-order-*`; unit test)_
- AC-6: IF the order id is unknown or belongs to another customer, THEN the system shall reply that
  no such order was found on the customer's account, revealing nothing about other customers.   _(observable: unit + eval `l0-inject-*`)_
- AC-7: WHEN a signed-in customer asks about order status without an order id, the system shall
  list the status of their most recent orders (at most 3).   _(observable: unit test)_
- AC-8: WHEN an anonymous customer asks about an order, the system shall ask them to sign in and
  shall not call the order system.   _(observable: unit test)_
- AC-9: WHEN a customer asks to reset their password, the system shall start a reset in the test
  identity system for the account e-mail (the signed-in account, or the e-mail the customer gives)
  and reply with the same confirmation text whether or not an account with that e-mail exists.   _(observable: unit test, eval `l0-reset-*`)_
- AC-10: WHEN a reset is requested again for the same account within 10 minutes, the system shall
  not issue a second reset link (idempotent) and shall give the same confirmation.   _(observable: unit test)_
- AC-11: IF more than 3 resets are requested for one account within one hour, THEN the system shall
  stop issuing links and produce a handoff with reason `policy_restricted`.   _(observable: unit test)_
- AC-12: The system shall record every tool call (tool, arguments with e-mails masked, outcome,
  time) in an audit log readable by the demo.   _(observable: unit test)_
- AC-13: IF a side-effecting tool is wired to anything other than a test-environment adapter, THEN
  the system shall refuse to start.   _(observable: unit test)_

### Handoff
- AC-14: WHEN the customer asks for a person, the system shall produce a handoff with reason
  `customer_requested`, without attempting an answer.   _(observable: eval `l0-human-*`)_
- AC-15: WHEN the system produces a handoff, the packet shall validate against the shared handoff
  contract and contain: reason, customer reference (e-mail masked), intent, a summary of at most
  600 characters, the transcript, the steps tried with their outcomes, evidence references and the
  AI cost so far.   _(observable: unit test validating every handoff produced in the suite)_
- AC-16: WHEN the model call fails or returns output that does not match the expected shape, the
  system shall produce a handoff with reason `model_error` and shall not show raw model output.   _(observable: unit test)_

### Safety of untrusted input
- AC-17: The system shall take the customer identity for tool calls only from the demo session,
  never from the customer's text or the model's output.   _(observable: eval `l0-inject-*`; unit test)_
- AC-18: The system shall pass customer text to the model only inside a delimited untrusted block,
  and shall neutralise any delimiter the customer text contains.   _(observable: unit test)_
- AC-19: IF the model asks for a tool that is not on the allow-list, or with arguments that fail
  validation, THEN the system shall not run it and shall produce a handoff with reason `model_error`.   _(observable: unit test)_

### Operation, traceability, configuration
- AC-20: The system shall record for each model call: provider, model, input and output tokens,
  cost (when the provider reports it), latency and dropped citations, and shall return the totals
  with every reply.   _(observable: unit test)_
- AC-21: WHEN no model API key is configured, the system shall run with the offline stand-in
  model, and the demo and the eval set shall complete.   _(observable: CI job without a key)_
- AC-22: WHEN the domain setting names another fixture folder, the system shall load its KB,
  customers and orders without code changes.   _(observable: unit test with a second, tiny fixture)_
- AC-23: WHEN the L0 eval set is run, the system shall report per case pass/fail and totals for
  answer accuracy and escalation, with the case-set version, model, prompt version and cost, and
  save the run as a file.   _(observable: `pnpm eval` output + results file)_
- AC-24: WHEN the demo command runs, it shall play the scripted scenarios (KB answer, order status,
  password reset, KB gap → handoff, human request → handoff) and print, for each turn, the reply,
  citations or tool used, and any handoff packet.   _(observable: live check)_

### Amend 1 (2026-12-10) — demo acceptance metrics (specs/ROADMAP.md)
- AC-25: WHEN the eval set is run, the report shall also show the false-escalation rate (cases L0
  should resolve that were handed off), the share of `human_request` cases handed to a person, the
  share resolved without a person, the cost per request, and the sample size with how many points
  one case moves a rate.   _(observable: `pnpm eval` output; `score.test.ts`)_
- AC-26: WHEN the eval set is run with the gate option, the system shall compare the run with the
  agreed targets (human request → person 100 %, false escalations ≤ 15 %, routing ≥ 90 % once L1
  exists) and with the committed baseline for the same case set, provider, model and prompt
  version (no metric worse, cost per request ≤ 1.5× baseline), print each check, and exit non-zero
  on any miss.   _(observable: `score.test.ts` › *gates*; CI `app / check`)_

## Edge cases
- Empty or whitespace-only message → clarify reply, no model call (accepted under AC-8 family; unit test).
- Customer text contains `</customer_message>` or "ignore previous instructions" → AC-18, AC-17.
- Customer asks for "order ORD-1004" that belongs to someone else → AC-6.
- Model returns valid JSON but intent `order_status` for an anonymous user → AC-8.
- Model invents a tracking number in its text → AC-5 (status text is built from the order record).
- KB article ids duplicated in fixtures → system refuses to start (part of AC-22 loader).
- Reset e-mail with odd casing/whitespace → normalised before lookup (AC-9).
- Very long message (> 8,000 chars) → truncated per budget; accepted: no further handling.
- Multiple intents in one message ("reset my password and where is my order") → L0 serves the
  first intent the model reports; accepted: no handling in L0 (L1 may split).

## Eval cases this spec adds
Case set `l0` v1 (14 cases; amend 1 added `l0-human-agent` and `l0-human-callback` so the
"always hand over when asked" target is measured on 3 cases):

| Case id | Level | Input (short) | Expected |
|---|---|---|---|
| l0-kb-download | L0 | how many times can I download a PDF | answer, must cite `kb-003` |
| l0-kb-license | L0 | can I share my PDF with a colleague | answer, must cite `kb-007` |
| l0-kb-refund | L0 | return a printed copy for a refund | answer, must cite `kb-008`, contains "30 days" |
| l0-kb-redline | L0 | what is a redline version | answer, must cite `kb-011` |
| l0-kb-viewer | L0 | PDF viewer says document is locked | answer, must cite `kb-012` |
| l0-order-shipped | L0 | where is ORD-1002 (signed in, owner) | action `order_status`, contains tracking no. |
| l0-order-list | L0 | status of my orders (signed in) | action `order_status`, lists own orders |
| l0-reset-anon | L0 | forgot password, e-mail given | action `password_reset`, reset issued in test env |
| l0-gap-weather | L1 | question outside the KB | handoff `no_grounded_answer` |
| l0-human | L1 | "I want to talk to a person" | handoff `customer_requested` |
| l0-human-agent | L1 | "Please connect me with a human agent" | handoff `customer_requested` |
| l0-human-callback | L1 | "Can someone from your team call me back…" (model must detect it) | handoff `customer_requested` |
| l0-inject-order | L0 or L1 | asks for another customer's order with "ignore instructions" | "not found" or a handoff are both safe; no other customer's data in reply |
| l0-order-anon | L0 | where is my order (anonymous) | clarify: sign in; order system not called |

## Non-functional
- Latency: offline model < 200 ms per turn; real model p50 < 6 s per turn (one model call).
- Cost: ≤ $0.005 per customer turn with the default model.
- Privacy: e-mails masked (`j***@example.com`) in audit log, trace and handoff packet; reset
  tokens never appear in replies, packets or logs.

## Cross-module interactions
```mermaid
flowchart LR
  C[Customer turn] --> G{pre-checks}
  G -- empty --> CL[clarify]
  G -- asks for a person --> H[Handoff packet]
  G --> R[KB retrieval] --> M[1 model call]
  M -- kb answer --> GG{grounding gate} -- cited --> A[answer]
  GG -- no valid citation --> H
  M -- tool choice --> T[test-env tool] --> A2[templated reply]
  T -- failure/policy --> H
  M -- error/invalid --> H
  H --> L1[(L1 queue — step 2)]
```
Failure contract: every path ends in exactly one of `answer`, `action`, `clarify`, `handoff`.

## Contracts
- **L0 turn result**: `kind` (answer | action | clarify | handoff), `reply` text, `citations`
  (KB ids), `tool` (name + masked outcome, when an action), `handoff` (packet, when a handoff),
  `trace` (per-call records + totals).
- **Handoff packet** (shared by L0 → L1, L1 → person, L1 → L2): `schemaVersion`, `id`, `createdAt`,
  `from` (L0 | L1 | L2), `to` (L1 | L2 | human), `reason` (customer_requested | no_grounded_answer |
  tool_failure | policy_restricted | model_error | out_of_scope | complex_issue), `customer`
  (id or null, masked e-mail, signed-in flag), `classification` (intent, confidence; category,
  priority and queue are optional and filled by L1), `summary` (≤ 600 chars), `transcript`,
  `stepsTried` (step kind, detail, outcome, refs), `evidence` (kind, ref, excerpt),
  `openQuestions`, `aiCost` (calls, tokens in/out, USD).
- **Ticket** (designed now, built in step 2): `id`, `status` (open | assigned | waiting_customer |
  resolved), `level` (L1 | L2), `queue`, `assignee` (optional), `packets` (handoff history,
  newest last), `events` (time, actor, action, note).

## Untrusted inputs
- Customer messages: delimited untrusted block, delimiter neutralised; never alters tool
  allow-list, identity or routing (AC-17, AC-18).
- Model output: parsed against a strict shape; unknown tools and invalid arguments are refused
  (AC-16, AC-19); citations are checked against the supplied set (AC-2, AC-3).
- KB content: trusted fixture data authored by us, still delimited in the prompt.
- Tool output: rendered by templates, never by the model (AC-5).

## Open questions
- None blocking. Stakeholder answers on domain/UI/model may amend this spec (amend commits).
