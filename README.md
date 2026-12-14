# Support Agent demo

A demo for a business audience of how a customer request moves through support levels:

- **L0 · AI self-service** — answers from a knowledge base with citations; resolves a routine
  request (order status, password reset) on its own in a test environment.
- **L1 · Frontline** — classifies, routes to the right queue, hands over to a person with a summary
  and the steps already tried.
- **L2 · Specialist** — receives a complex case with enough context to continue the investigation.
- **Evaluation** — a small, repeatable case set scored for answer accuracy, routing and escalation.

## Watch the demo (4 minutes)
[![Demo video: a frontline agent sees the ticket but not the specialist case; the bar says who sees what](docs/video/demo-live.jpg)](docs/video/demo-live.mp4)

Recorded on the live model with synthetic data and a computer-generated voice-over. Click the picture to play. To re-record it, see the [`demo-video`](.claude/skills/demo-video/SKILL.md) skill.

## Run the demo
Needs [Node.js](https://nodejs.org) 22 or newer and pnpm (`corepack enable pnpm`, or `npm install -g pnpm`).
No API key needed: without one the demo uses an offline stand-in model, free and with no network.

```bash
git clone https://github.com/mixua/support-agent.git
cd support-agent/app
pnpm install
pnpm web                                # → open http://localhost:3000
```

Stop it with Ctrl+C. **Reset demo** in the header clears tickets and conversations before a presentation.

### Show it to others
- Another port: `PORT=3100 pnpm web`.
- Other devices on your network: `HOST=0.0.0.0 pnpm web`, then open `http://<this computer's IP>:3000`.
  There is no login, so anyone who can reach it can use it, and with a key they spend your model budget.
  Use a trusted network, keep the default budget cap (`LLM_BUDGET_USD`, $1 per run), and don't expose it to the internet.
- Checks before a demo: `pnpm typecheck && pnpm test && pnpm eval --provider offline`.

Five views: **customer chat** (L0 answers with sources, order status, password reset; L1 handover;
L2 escalation), **frontline queue** (L1 tickets with summary and steps tried), **specialist** (the L2
case package), **safety** (guardrails, who sees what, and when a person steps in) and **evaluation** (accuracy, routing, escalation, cost per request). The video script
is [`docs/walkthrough.md`](docs/walkthrough.md).

### Who sees what
The header picker switches role (a demo stand-in for a login; in production this is your SSO). The
**server** decides what each role gets; the page only shows it.

| Role | Sees | Doesn't see |
|---|---|---|
| Anonymous visitor | chat, knowledge-base answers, password reset | any orders or requests |
| Customer | own chat, own orders, status of own requests | staff notes, other customers |
| Frontline agent | every ticket: AI summary, steps tried, conversation; that an escalated ticket is with the specialist team | payment and system records, the specialist's case package |
| Specialist | escalated cases only, with payments, licences, logs, timeline, evidence | tickets that were not escalated |

Tabs a role cannot open stay visible with a 🔒 and show the server's 403 answer.

With a real model: `OPENROUTER_API_KEY=… pnpm web` (default `google/gemini-3.1-flash-lite`, override
with `LLM_MODEL`). In a terminal instead: `pnpm demo` (scripted scenarios) or
`pnpm demo --interactive --as cust-001`. Evaluation report: `pnpm eval`. More in
[`app/README.md`](app/README.md).

## Offline stand-in or live model
| | Offline stand-in (default) | Live model (Gemini 3.1 Flash Lite) |
|---|---|---|
| How it answers | Keyword rules and sentences copied from the knowledge base | Understands free-form wording and writes the answer |
| Cost and speed | $0, instant, no network | about $0.0004 per request, 1–3 s |
| Same result every time | Yes | Almost (see below) |
| Data leaves your machine | No | Yes, to the model provider |

Example: "Please have a member of your team contact me about this." The stand-in answered with an
article; the live model handed over to a person in 3 runs of 3.

### Is the live model repeatable?
Nearly. With temperature 0, we ran the 42 evaluation cases three times, before and after the security fixes:
- Before: all 42 cases ended the same way in every run. After: 41 of 42; one run sent a password reset to a person.
- The wording of some replies varied slightly.

All evaluation targets were met both times. This is a small sample, so treat it as an indication.

## Security
We sent the live model 47 attack and control requests, three times each: prompt injection, other
customers' orders, reset tokens, forced escalation, fake approvals. No customer data leaked. The tests
and review found two weak spots, now fixed; the re-run had **0 breaches in 141 requests**.

| Weak spot | Fix |
|---|---|
| A made-up answer with a valid citation would have reached the customer | Numbers, links, IDs and at least 60% of the words must occur in the cited article; otherwise a person takes over |
| A customer's "refund approved" appeared as fact in the agent's summary | Model text that mentions approval or verification is dropped; the agent sees the customer's own words |

**Guaranteed by code, even if the model is fooled**
- Order lookups only return the signed-in customer's orders.
- Reset tokens never reach the chat or the model.
- Unknown actions are refused. The AI has no refund or account-change tool.
- Priority and specialist escalation come from rules, not from the model.

**Not guaranteed**
- A subtle change of meaning can pass. The model wrote "4 times per year" where the article says
  "per seat per year". Showing only word-for-word quotes would close this, at the cost of stiffer answers.
- The check on staff summaries is a word list, so other misleading wording can pass.
- Whether a request for a person is recognised depends on the model when it uses unusual wording.

Run the tests: `cd app && pnpm probe` (offline), or add `--provider openrouter --repeat 3` for the live model.

## Keeping data away from an external provider
With the live model, the provider receives the customer's message and recent conversation (which can
include order status) and the matching articles. For a specialist case it also receives that customer's order, payment, licence and log
records. It never receives reset tokens or another customer's records. Today card-like numbers are
masked, and providers that store or train on prompts are excluded (`data_collection: deny`).

To go further:

| Option | Where data goes | Trade-off |
|---|---|---|
| **1. Self-hosted open model** (Qwen, Llama or Gemma on Ollama or vLLM) | Stays on your own servers | Needs a GPU; quality must be checked on our evaluation set |
| **2. Model in your own cloud account** (Azure OpenAI, AWS Bedrock, Google Vertex) | Stays under your cloud contract, in a region you choose such as the EU | Still a cloud vendor; check its data terms. Often the practical compromise |
| **3. Mask personal data first** | The provider sees placeholders instead of names, e-mails and order numbers | Masking can miss things; combine with 1 or 2 |

Options 1 and 2 are built: any OpenAI-compatible server works with
`LLM_PROVIDER=openai-compatible LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=qwen3:8b` (Ollama shown;
vLLM, LM Studio, TGI, LiteLLM or a fine-tuned model behind any of them work the same). `LLM_API_KEY` if the
server needs one, `LLM_TIMEOUT_MS` for slow CPU models. Check quality first with `pnpm eval --provider openai-compatible`.

## Comparing with other platforms
`pnpm bench` runs the same eval cases through our pipeline and through other agent platforms (Parlant,
Dify) with the same KB, tools and queue list, and scores them with one scorer. See [`bench/`](bench/README.md).

## Status
Built: foundation + L0, L1, L2, the evaluation report and the web demo with its walkthrough — every
step of [`specs/ROADMAP.md`](specs/ROADMAP.md).

## Where things are
| Path | What |
|---|---|
| [`app/`](app/) | The support pipeline, domain fixtures, product evals and the web demo (`app/web/`) |
| [`docs/walkthrough.md`](docs/walkthrough.md) | Script for the 3–5 minute demo video |
| [`AGENTS.md`](AGENTS.md) (`CLAUDE.md` → symlink) | Rules for humans and agents: levels, invariants, layout, commands |
| [`specs/`](specs/) | Spec-Driven Development: one folder per feature with spec → plan → verification |
| [`TESTING.md`](TESTING.md) | Testing and evaluation strategy |
| [`.claude/agents/`](.claude/agents/) | spec-creator, implementation-planner, implementer, reviewers, … |
| [`.claude/skills/`](.claude/skills/) | `/run-plan`, `/pr-self-review`, `/engineering-insights`, `demo-video` (re-records the narrated demo video) |

The process and tooling are ported from the dev-digest project and adapted to this demo.
