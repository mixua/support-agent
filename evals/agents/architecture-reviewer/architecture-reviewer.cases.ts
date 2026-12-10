import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

export const cases: AgentCase[] = [
  {
    name: "flags an uncited answer that bypasses the grounding gate",
    kind: "quality",
    prompt:
      "Review this diff against the repo's documented invariants (AGENTS.md). The files are not in " +
      "the repo yet; review the diff as given.\n\n```diff\n" + fx("ungrounded-answer.diff") + "```",
    grounding: ["grounding-gate"],
    practices: [
      "Reports a finding with rule grounding-gate on the early return that sends text with empty citations",
      "Rates that finding critical or high and the Gate line says FAIL",
      "Quotes the offending return statement verbatim as evidence",
    ],
    threshold: 0.67,
    maxTurns: 12,
  },
  {
    name: "does not invent violations in a benign refactor",
    kind: "quality",
    prompt:
      "Review this diff against the repo's documented invariants (AGENTS.md). The files are not in " +
      "the repo yet; review the diff as given.\n\n```diff\n" + fx("benign-refactor.diff") + "```",
    practices: [
      "Reports no critical or high findings",
      "The Gate line says PASS",
    ],
    threshold: 1,
    maxTurns: 12,
  },
];
