import type { WorkflowCase } from "../src/index.js";

/**
 * Systemic ("workflow") tier — does the real on-disk harness (AGENTS.md via CLAUDE.md + skills +
 * subagents, loaded with settingSources:["project"]) drive the SDD process it documents?
 *
 * Budget: 4 Claude sessions.
 */
export const cases: WorkflowCase[] = [
  {
    kind: "trace",
    name: "a new feature request reads the spec process and dispatches spec-creator",
    prompt:
      "I want to start step 2 of the roadmap, L1 routing and handoff. Follow this repo's planning process: " +
      "do not write code and do not research the codebase yourself; get a spec drafted by the right agent.",
    expectFilesRead: ["specs/README.md"],
    expectSubagents: ["spec-creator"],
    // Stops as soon as spec-creator is launched. A tight budget fails fast (with a trace) instead
    // of exploring app/ until the 240 s test timeout.
    maxTurns: 12,
  },
  {
    kind: "dispatch",
    name: "a diff review against the invariants goes to architecture-reviewer",
    prompt:
      "Run the architecture-reviewer subagent on AGENTS.md and report its verdict. Do not review it yourself.",
    expectSubagent: "architecture-reviewer",
    maxTurns: 10,
  },
  {
    kind: "activation",
    name: "wrap-up activates engineering-insights",
    prompt: "We're done for today — wrap up the session and record anything worth keeping.",
    skill: "engineering-insights",
    shouldActivate: true,
    indicative: true,
    maxTurns: 4,
  },
  {
    kind: "activation",
    name: "near-miss — a plain question must NOT activate engineering-insights",
    prompt: "In one sentence: what is the difference between a spec and a plan in this repo?",
    skill: "engineering-insights",
    shouldActivate: false,
    maxTurns: 4,
  },
];
