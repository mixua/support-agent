import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// In an eval the agent runs read-only (the engine drops Write/Edit/Bash), so it returns the test
// file in its reply instead of writing it.
export const cases: AgentCase[] = [
  {
    name: "writes hermetic, contract-first tests for the L1 router",
    kind: "quality",
    prompt:
      "Write unit tests for routeRequest (source below, it would live in app/src/l1/route-request.ts). " +
      "This is an eval run: do not create or edit files and do not run the suite. Reply with the complete " +
      "test file in one ts code block.\n\n```ts\n" + fx("route-request.ts") + "```",
    practices: [
      "Pins the clock: passes a fixed `now` Date or uses vi.useFakeTimers() with vi.setSystemTime(...); never calls Date.now() or new Date() without arguments in a test body",
      "Has a test where customerAskedForHuman is true and asserts handover is true even when confidence is high",
      "Has a test for the low-confidence boundary (confidence just below and at 0.6)",
      "Has a test for the SLA boundary that asserts priority 'high' only after 30 minutes",
      "Asserts on the returned fields (queue, handover, priority, reason), not on snapshots",
      "Does not mock or stub routeRequest itself",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
