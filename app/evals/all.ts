/**
 * Shared by `pnpm eval` (run.ts) and the web demo's "Run evaluation" (SPEC-2026-12-10-demo-walkthrough
 * AC-7): load every case set and write the report files.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { z } from "zod";
import { CaseSet, Targets } from "./score.js";
import { renderHtml, renderMarkdown, type EvalReport } from "./report.js";

export const EVALS_DIR = dirname(fileURLToPath(import.meta.url));
export const RESULTS_DIR = join(EVALS_DIR, "results");
export const BASELINES_DIR = join(EVALS_DIR, "baselines");

export const loadTargets = () => Targets.parse(JSON.parse(readFileSync(join(EVALS_DIR, "targets.json"), "utf8")));

/** Every case set file in `evals/cases/`, sorted. */
export const caseSetFiles = () =>
  readdirSync(join(EVALS_DIR, "cases"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => join(EVALS_DIR, "cases", f));

export const loadCaseSet = (file: string): z.infer<typeof CaseSet> => CaseSet.parse(JSON.parse(readFileSync(file, "utf8")));

/** Writes `report-<provider>.{json,md,html}` and returns the base path and the Markdown. */
export function writeReport(report: EvalReport, outDir = RESULTS_DIR): { base: string; md: string } {
  mkdirSync(outDir, { recursive: true });
  const md = renderMarkdown(report);
  const base = join(outDir, `report-${report.provider}`);
  writeFileSync(`${base}.json`, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(`${base}.md`, md);
  writeFileSync(`${base}.html`, renderHtml(report));
  return { base, md };
}
