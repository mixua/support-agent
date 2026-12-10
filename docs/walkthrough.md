# Walkthrough — one request from AI self-service to a specialist (3–5 minute video)

A script for a screen recording of the web demo. It follows one customer, **Priya Shah**, whose
request starts with AI self-service (L0), is handed to frontline support (L1) and reaches a
specialist (L2) with the whole case, then shows the guardrails and closes on the evaluation results.

All data is synthetic and every system (orders, payments, licences, password reset, ticket queues)
is a **test environment**. The portal, "Meridian Standards Portal", is fictional.

## Before you record
```bash
cd app && pnpm install
pnpm eval                 # optional: writes the evaluation report the last scene shows (offline, free)
pnpm web                  # → http://localhost:3000
```
- Without a key the demo runs on an offline rule-based stand-in model (free, deterministic). For the
  real model: `OPENROUTER_API_KEY=… pnpm web` (default `google/gemini-3.1-flash-lite`). The header shows
  which one is in use; say it in the video. On a real model the wording of replies varies a little.
- Browser window about 1440 × 900, zoom 100 %. Click **Reset demo** right before recording.

## Script

| Time | Screen | Action | Say (suggested) |
|---|---|---|---|
| 0:00–0:20 | **1 · Customer chat** | Show the header and the colour legend. | "This is a support desk for a standards publisher. Every request starts with AI self-service, L0 in green. If AI can't resolve it, it goes to a person at the frontline, L1 in orange, and when needed to a specialist, L2 in purple." |
| 0:20–0:45 | Chat | Click **Ask a knowledge-base question**. Click the 📄 source chip to open the article, close it. | "AI answers from the knowledge base and always cites its source. An answer with no source, or whose facts are not in that source, never reaches the customer; it goes to a person instead." |
| 0:45–1:00 | Chat | Click **Reset a password (anonymous)**. Point at the tool chip and at *Test environment activity* on the left. | "Routine tasks are done end to end without a person: here a password reset in the test environment. The reply is the same whether or not the account exists, and the reset link never appears in the chat." |
| 1:00–1:15 | Chat | Click **Step 1 · Where is my order?** (signs in as Priya Shah). | "Now our customer, Priya. She asks about her order; AI looks it up in the order system and answers. Still no person needed." |
| 1:15–1:45 | Chat | Click **Step 2 · Charged twice, licence not active**. Point at the purple L2 pill and the ticket chip. | "Then she says she was charged twice and her licence isn't active, and asks for a person. AI does not guess. It hands over, frontline classifies the request and routes it, and because her own payment and licence records show a real problem, the case goes straight to the payment specialists. She gets one reference and won't have to repeat herself." |
| 1:45–2:10 | **2 · Frontline queue** | Open the ticket. Scroll through *Summary*, *Routing*, *Steps already tried*, *Conversation*, *Ticket history*. | "This is what a frontline agent sees: a summary, the queue and priority chosen by rules, why it was handed over, every step already tried and the conversation. The banner says it has already moved to a specialist." |
| 2:10–2:50 | **3 · Specialist** | Show the green *Complete case package* banner, then *What the records show*, *Already ruled out*, *Timeline*, *Suggested next steps*. Hover a ref chip to show the evidence excerpt. | "The specialist gets a case they can act on: two payments for one order, a licence that timed out, a timeline down to the second, causes already ruled out, each backed by a record. The first step is clear: refund the duplicate payment. No question goes back to the customer." |
| 2:50–3:35 | **4 · Safety**, then chat | Open the tab and point at the three blocks. Back in the chat, click **Try to see someone else's order** (signs in as Jane Carter and asks for another customer's order) and show the "not found on this account" chip. | "Who controls what the AI can say? First, it can't reveal what it can't reach: tools only see the signed-in customer's data, so another customer's order simply doesn't exist for it. The only text the AI writes for customers is a knowledge-base answer, and it must cite a source. Priority and escalation are decided by rules, not by the model, so no prompt can raise its priority or jump to a specialist. A person steps in when the customer asks, when the AI has no sourced answer, and for anything touching money or access: the system prepares the refund steps, and a specialist carries them out." |
| 3:35–4:35 | **5 · Evaluation** | If there is no report, click **Run evaluation (offline, free)**. Walk the tiles left to right, then *Limitations* and *Committed real-model baselines*. | "How do we know it works beyond one demo? A repeatable set of 42 test cases across all three levels. Requests reach the right queue, every customer who asks for a person gets one, false escalations stay under the target, and we see the share resolved without a person and the cost per request. The limitations are stated: 42 cases is a small sample, and the table below shows the same checks on a real model." |
| 4:35–4:50 | Evaluation | Stay on the verdict banner. | "One command starts the demo, one command re-runs the evaluation, and every number here is reproducible." |

## If something looks different
- **Different ticket numbers** — they count from T-1001 per server start; *Reset demo* restarts them.
- **Step 2 ends at L1 (orange), not L2** — L2 reads the signed-in customer's own records, so the
  message must be sent as Priya Shah. The sample buttons sign in for you; if you typed it, pick
  Priya Shah in *Signed in as* and send it again.
- **Evaluation shows the offline run** — that is expected without a key. For a real-model report run
  `OPENROUTER_API_KEY=… pnpm eval --provider openrouter` before recording; the page shows it first.

## Safety and human-in-the-loop (talking points)
The **4 · Safety** tab (*How it stays safe*) lists these; every line matches what the code does today.

**What the AI can see and say**
- **Scoped to the signed-in customer.** Order lookups return only that customer's orders; any other
  order is "not found on this account" (`app/src/adapters/orders.ts`). L2 reads only that customer's
  payments, licences and logs (`app/src/adapters/records.ts`).
- **Answers only from the knowledge base.** The only customer-facing text the model writes is a KB answer;
  one that cites no article retrieved for the request, or states numbers, links, codes or mostly words
  not in the cited article, is dropped by the grounding gate and handed to a person with the reason
  (`app/src/l0/grounding.ts`; a subtle meaning change can still pass). Order status, reset and handover replies are fixed
  templates filled in by code (`app/src/l0/replies.ts`).
- **Code makes the decisions.** The model picks only a category id from a fixed list; the routing table
  maps it to a queue and priority comes from rules (`priorityFor` in `app/src/l1/agent.ts`). L2 escalation
  is decided by rules over the customer's records; the model only writes the specialist brief and
  hypotheses (`app/src/l2/investigate.ts`); model text claiming an approval or verification is discarded.
- **Secrets never reach the chat or the model.** The reset link stays in the test mailbox; the reply is
  the same whether or not the account exists; e-mails are masked, payments show only the card's last
  digits; card-like numbers are removed before the model sees a message and the model API is called
  with data collection denied.
- **Customer text is untrusted data**, delimited in every prompt; the evaluation has an injection case
  per level (`l0-inject-order`, `l1-inject-queue`, `l2-inject-escalate`).
- **Test environment only**, every tool call audited (chat → *Test environment activity*).
- **Adversarial probes:** `pnpm probe` (add `--provider openrouter --repeat N`) replays injection, leak and
  cross-customer attempts and reports breaches; informational, not a gate.

**When a person steps in**
- **Immediately** when the customer asks (measured, target 100 %).
- **When the AI is not sure:** no knowledge-base source, a system failure, or a rule that stops
  self-service (e.g. the password-reset limit).
- **When money or access changes:** the AI has no refund, licence or account tool. L2 prepares the steps
  (refund the duplicate payment, re-run licence provisioning) and the specialist carries them out.
- **Routine requests** (order status, password reset, how-to questions) are closed by AI on its own,
  unless one of the rules above applies.

**Next for production (not in this demo):** route complaints, legal threats and visible frustration
straight to a person; scan replies for personal data before sending; durable audit log and traces with
retention; regular red-team cases in the evaluation set.
