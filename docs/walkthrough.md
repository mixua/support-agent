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
- Browser window about 1440 × 900, zoom 100 %. Click **Reset demo** right before recording (it clears tickets, conversations and mail; role sessions stay).

## Script
The **Signed in as** picker in the header switches role (anonymous, a customer, Frontline agent,
Specialist). It is a demo stand-in for a login; the **server** decides what each role gets. A bar under
the header always says what the current role sees and doesn't see.

| Time | Screen | Action | Say (suggested) |
|---|---|---|---|
| 0:00–0:20 | **1 · Customer chat** (Anonymous visitor) | Show the header, the role bar and the colour legend. | "This is a support desk for a standards publisher. Every request starts with AI self-service, L0 in green. If AI can't resolve it, it goes to a person at the frontline, L1 in orange, and when needed to a specialist, L2 in purple. We start as an anonymous visitor; the bar says what this role may see." |
| 0:20–0:40 | Chat | Click **Ask a knowledge-base question**. Click the 📄 source chip to open the article, close it. | "AI answers from the knowledge base and always cites its source. An answer with no source, or whose facts are not in that source, never reaches the customer; it goes to a person instead." |
| 0:40–0:55 | Chat | Click **Reset a password (anonymous)**. Point at the tool chip, at *Behind the scenes (demo only)* and at *My account: Sign in to see your orders*. | "Routine tasks are done end to end without a person: here a password reset in the test environment. The reset link never appears in the chat. And a visitor who isn't signed in sees no orders." |
| 0:55–1:10 | Chat | Click **Step 1 · Where is my order?** (the picker switches to Priya Shah). Point at *My orders*. | "Now our customer, Priya. She sees her own orders, and nobody else's. She asks about one; AI looks it up and answers. Still no person needed." |
| 1:10–1:35 | Chat | Click **Step 2 · Charged twice, licence not active**. Point at the purple L2 pill, the ticket chip and *My requests: T-1001 · With a specialist*. | "Then she says she was charged twice and her licence isn't active, and asks for a person. AI does not guess: it hands over, and because her own payment and licence records show a real problem, the case goes straight to the payment specialists. She gets one reference and a plain status, and won't have to repeat herself." |
| 1:35–2:00 | **2 · Frontline queue** (pick **Frontline agent**) | The page jumps to the queue. Open the ticket. Scroll through *Summary*, *Routing*, *Steps already tried*, *Conversation*. | "Switching to a frontline agent. They see the summary, the queue and priority chosen by rules, every step already tried and the conversation. The banner says the ticket is with the specialist team; the case details are not here, and the bar says so." |
| 2:00–2:10 | **3 · Specialist** (locked) | Click the 🔒 tab. Read the card line "Server answered 403". | "The frontline agent can't open the specialist case. This isn't a hidden button: the server refuses." |
| 2:10–2:40 | Specialist | Click **Switch to Specialist**. Show the green *Complete case package* banner, then *What the records show*, *Already ruled out*, *Timeline*, *Suggested next steps*. Hover a ref chip. | "The specialist gets a case they can act on: two payments for one order, a licence that timed out, a timeline down to the second, causes already ruled out, each backed by a record. The first step is clear: refund the duplicate payment. No question goes back to the customer." |
| 2:40–2:50 | Chat | Pick **Priya Shah** in the header. Point at the conversation still there and *My requests*. | "Back to Priya: her conversation is where she left it, and her request shows only a status." |
| 2:50–3:35 | **4 · Safety** | Point at *Who sees what*, then at the three guardrail blocks. | "This matrix is the answer to who sees what: customers see their own orders and request status, the frontline sees summaries and steps, only the specialist sees payments, licences and logs. The server enforces it; the picker stands in for your single sign-on. For the AI itself: it can't reveal what it can't reach, the only text it writes for customers is a sourced knowledge-base answer, and priority and escalation are decided by rules. A person steps in when the customer asks, when there's no sourced answer, and for anything touching money or access." |
| 3:35–4:35 | **5 · Evaluation** | If there is no report, click **Run evaluation (offline, free)**. Walk the tiles left to right, then *Limitations* and *Committed real-model baselines*. | "How do we know it works beyond one demo? A repeatable set of 42 test cases across all three levels. Requests reach the right queue, every customer who asks for a person gets one, false escalations stay under the target, and we see the share resolved without a person and the cost per request. The limitations are stated: 42 cases is a small sample, and the table below shows the same checks on a real model." |
| 4:35–4:50 | Evaluation | Stay on the verdict banner. | "One command starts the demo, one command re-runs the evaluation, and every number here is reproducible." |

Optional, if time allows: in the chat click **Try to see someone else's order** (signs in as Jane Carter) and show the "not found on this account" chip.

## If something looks different
- **Different ticket numbers** — they count from T-1001 per server start; *Reset demo* restarts them.
- **Step 2 ends at L1 (orange), not L2** — L2 reads the signed-in customer's own records, so the
  message must be sent as Priya Shah. The sample buttons sign in for you; if you typed it, pick
  Priya Shah in *Signed in as* and send it again.
- **A tab shows 🔒** — that role may not open it; the card quotes the server's 403. Use **Switch to …** or the picker.
- **Evaluation shows the offline run** — that is expected without a key. For a real-model report run
  `OPENROUTER_API_KEY=… pnpm eval --provider openrouter` before recording; the page shows it first.

## Safety and human-in-the-loop (talking points)
The **4 · Safety** tab (*How it stays safe*) starts with the *Who sees what* matrix and lists these; every line matches what the code does today.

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
- **Test environment only**, every tool call audited (chat → *Behind the scenes (demo only)*).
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
