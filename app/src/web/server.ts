/**
 * Web demo (SPEC-2026-12-10-demo-walkthrough AC-1).
 *   pnpm web                         # http://localhost:3000, offline stand-in model without a key
 *   OPENROUTER_API_KEY=… pnpm web    # real model (LLM_MODEL to override)
 *   PORT=8080 HOST=0.0.0.0 pnpm web  # other port / listen beyond localhost
 */
import { createServer } from "node:http";
import { createDemoApp } from "./api.js";

const app = createDemoApp();
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";

createServer((req, res) => void app.handle(req, res)).listen(port, host, () => {
  const { llm, domain } = app.env;
  console.log(`\n${domain.info.name} — support demo (L0 → L1 → L2 + evaluation)`);
  console.log(`Model: ${llm.name} (${llm.model})${llm.name === "offline" ? " · no API key: rule-based stand-in" : ""}`);
  console.log(`Open http://${host === "0.0.0.0" ? "localhost" : host}:${port}  ·  Ctrl+C to stop\n`);
});
