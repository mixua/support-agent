# Walkthrough — one request from AI self-service to a specialist (3–5 minute video)

A script for a screen recording of the web demo. It follows one customer, **Priya Shah**, whose
request starts with AI self-service (L0), is handed to frontline support (L1) and reaches a
specialist (L2) with the whole case, then closes on the evaluation results.

All data is synthetic and every system (orders, payments, licences, password reset, ticket queues)
is a **test environment**. The portal, "Meridian Standards Portal", is fictional.

## Before you record
```bash
cd app && pnpm install
pnpm eval                 # optional: writes the evaluation report the last scene shows (offline, free)
pnpm web                  # → http://localhost:3000
```
- Without a key the demo runs on an offline rule-based stand-in model (free, deterministic). For the
  real model: `OPENROUTER_API_KEY=… pnpm web` (default `anthropic/claude-haiku-4.5`). The header shows
  which one is in use; say it in the video. On a real model the wording of replies varies a little.
- Browser window about 1440 × 900, zoom 100 %. Click **Reset demo** right before recording.

## Script

| Time | Screen | Action | Say (suggested) |
|---|---|---|---|
| 0:00–0:20 | **1 · Customer chat** | Show the header and the colour legend. | "This is a support desk for a standards publisher. Every request starts with AI self-service, L0 in green. If AI can't resolve it, it goes to a person at the frontline, L1 in orange, and when needed to a specialist, L2 in purple." |
| 0:20–0:50 | Chat | Click **Ask a knowledge-base question**. Click the 📄 source chip to open the article, close it. | "AI answers from the knowledge base and always cites its source. An answer with no source never reaches the customer; it goes to a person instead." |
| 0:50–1:10 | Chat | Click **Reset a password (anonymous)**. Point at the tool chip and at *Test environment activity* on the left. | "Routine tasks are done end to end without a person: here a password reset in the test environment. The reply is the same whether or not the account exists, and the reset link never appears in the chat." |
| 1:10–1:40 | Chat | Click **Step 1 · Where is my order?** (signs in as Priya Shah). | "Now our customer, Priya. She asks about her order; AI looks it up in the order system and answers. Still no person needed." |
| 1:40–2:10 | Chat | Click **Step 2 · Charged twice, licence not active**. Point at the purple L2 pill and the ticket chip. | "Then she says she was charged twice and her licence isn't active, and asks for a person. AI does not guess. It hands over, frontline classifies the request and routes it, and because her own payment and licence records show a real problem, the case goes straight to the payment specialists. She gets one reference and won't have to repeat herself." |
| 2:10–2:40 | **2 · Frontline queue** | Open the ticket. Scroll through *Summary*, *Routing*, *Steps already tried*, *Conversation*, *Ticket history*. | "This is what a frontline agent sees: a summary, the queue and priority chosen by rules, why it was handed over, every step already tried and the conversation. The banner says it has already moved to a specialist." |
| 2:40–3:30 | **3 · Specialist** | Show the green *Complete case package* banner, then *What the records show*, *Already ruled out*, *Timeline*, *Suggested next steps*. Hover a ref chip to show the evidence excerpt. | "The specialist gets a case they can act on: two payments for one order, a licence that timed out, a timeline down to the second, causes already ruled out, each backed by a record. The first step is clear: refund the duplicate payment. No question goes back to the customer." |
| 3:30–4:30 | **4 · Evaluation** | If there is no report, click **Run evaluation (offline, free)**. Walk the tiles left to right, then *Limitations* and *Committed real-model baselines*. | "How do we know it works beyond one demo? A repeatable set of 38 test cases across all three levels. Requests reach the right queue, every customer who asks for a person gets one, false escalations stay under the target, and we see the share resolved without a person and the cost per request. The limitations are stated: 38 cases is a small sample, and the table below shows the same checks on a real model." |
| 4:30–4:45 | Evaluation | Stay on the verdict banner. | "One command starts the demo, one command re-runs the evaluation, and every number here is reproducible." |

## If something looks different
- **Different ticket numbers** — they count from T-1001 per server start; *Reset demo* restarts them.
- **Step 2 ends at L1 (orange), not L2** — L2 reads the signed-in customer's own records, so the
  message must be sent as Priya Shah. The sample buttons sign in for you; if you typed it, pick
  Priya Shah in *Signed in as* and send it again.
- **Evaluation shows the offline run** — that is expected without a key. For a real-model report run
  `OPENROUTER_API_KEY=… pnpm eval --provider openrouter` before recording; the page shows it first.
