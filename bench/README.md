# Head-to-head benchmark

The same eval cases through our pipeline and through other agent platforms, scored by the same
code. Spec: [`specs/2026-12-14-head-to-head-bench/`](../specs/2026-12-14-head-to-head-bench/spec.md).
Results: [`app/evals/bench/results/README.md`](../app/evals/bench/results/README.md).

## How it works

- `cd app && pnpm bench` starts a **test-env tool server** on `http://127.0.0.1:8790`: the same KB,
  test-env order and identity systems and queue list our pipeline uses, as HTTP tools
  (`kb_search`, `order_status`, `password_reset`, `handoff`). `GET /brief` returns the shared rules,
  `GET /openapi.json` the tool schema.
- For each case the runner opens a fresh test environment, binds the signed-in customer to it (the agent
  cannot choose whose orders it reads), plays the customer's turns to the agent and scores the reply and
  what the agent did (tool calls, reset mails, handoff queue) with `app/evals/bench/score.ts`.
- Default cases: the `l0`, `l1` and `l1-conversation` sets (33 cases). The L2 set is left out: the other
  platforms have no access to back-office records and build no specialist packet.

**Agent contract.** `POST <url>/turn` with
`{conversationId, message, history:[{role,text}], customer:{signedIn,name}}` → `{reply, model?, usd?, tokensIn?, tokensOut?}`.
Citations are the `[kb-NNN]` ids in the reply.

## Runs

```bash
cd app
# 1. Our pipeline on OpenRouter (same cheap model as the demo, ~$0.01 for 33 cases)
OPENROUTER_API_KEY=… LLM_BUDGET_USD=0.10 pnpm bench --ours --label ours-openrouter

# 2. Our pipeline on a self-hosted open model (Ollama; nothing leaves the machine)
ollama pull qwen3:8b
LLM_PROVIDER=openai-compatible LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=qwen3:8b \
  pnpm bench --ours --label ours-selfhosted-qwen3-8b

# 3. Parlant (open source, Apache 2.0), same model through OpenRouter
pnpm bench --serve &                                   # tools for the agent
python -m venv .venv-parlant && .venv-parlant/bin/pip install -r ../bench/parlant/requirements.txt
OPENROUTER_API_KEY=… .venv-parlant/bin/python ../bench/parlant/agent.py &
kill %1; pnpm bench --agent parlant=http://127.0.0.1:8800/bench

# 4. Dify (self-hosted with Docker), same model through its OpenRouter plugin
#    Set up the app once (below), then:
DIFY_API_URL=http://localhost/v1 DIFY_APP_KEY=app-… python ../bench/dify/shim.py &
pnpm bench --agent dify=http://127.0.0.1:8802
```

Each run writes `app/evals/bench/results/<label>.json` and rebuilds the comparison table in
`results/README.md` from every result file there.

## Dify app setup (once)

1. `git clone https://github.com/langgenius/dify && cd dify/docker && cp .env.example .env && docker compose up -d`, open http://localhost/install.
2. Settings → Model Provider: install **OpenRouter**, add the key, enable `google/gemini-3.1-flash-lite`.
3. Tools → Custom → Create: import the schema from `http://host.docker.internal:8790/openapi.json?server=http://host.docker.internal:8790`
   (run `pnpm bench --serve --host 0.0.0.0` first if your Docker cannot reach the host's loopback).
4. Studio → Create **Agent** app: model `google/gemini-3.1-flash-lite`, temperature 0; add an input variable
   `customer` (text); instructions = the text of `GET /brief` followed by `The customer is {{customer}}.`;
   add the four custom tools. Publish, then API Access → create the app key.

## Fairness notes

- Every platform gets the same rules text, the same tools and the same model where it lets us choose.
- Only our pipeline reports priority, clarifying questions and handoff-packet completeness, so those are
  not compared.
- One run per platform: one case moves a rate by about 3 points. Treat small differences as noise.
