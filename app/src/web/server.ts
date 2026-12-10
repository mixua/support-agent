/**
 * Web demo (SPEC-2026-12-10-demo-walkthrough AC-1).
 *   pnpm web                         # http://localhost:3000, offline stand-in model without a key
 *   OPENROUTER_API_KEY=… pnpm web    # real model (LLM_MODEL to override)
 *   PORT=8080 pnpm web               # other port
 * HOST=<address> listens beyond localhost: the API has no login, so anyone who can reach it can read
 * the demo tickets and spend the model key. Use it only on a trusted network.
 */
import { createServer } from "node:http";
import { createDemoApp } from "./api.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
const loopback = ["127.0.0.1", "localhost", "::1"].includes(host);
const app = createDemoApp({ allowAnyHost: !loopback });

createServer((req, res) => void app.handle(req, res)).listen(port, host, () => {
  const { llm, domain } = app.env;
  console.log(`\n${domain.info.name} — support demo (L0 → L1 → L2 + evaluation)`);
  console.log(`Model: ${llm.name} (${llm.model})${llm.name === "offline" ? " · no API key: rule-based stand-in" : ""}`);
  if (!loopback) console.warn(`WARNING: listening on ${host} with no login; anyone on this network can use the demo and its model key.`);
  console.log(`Open http://localhost:${port}  ·  Ctrl+C to stop\n`);
});
