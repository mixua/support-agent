import { describe, expect, it } from "vitest";
import { mkdtempSync, cpSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadDomain, parseArticle } from "./load.js";

const tiny = resolve(import.meta.dirname, "../../test-fixtures/tiny");

describe("domain fixtures", () => {
  it("loads the default standards portal: 15 articles, customers, orders", () => {
    const d = loadDomain("standards-portal");
    expect(d.kb).toHaveLength(15);
    expect(d.customers.length).toBeGreaterThan(0);
    expect(d.orders.length).toBeGreaterThan(0);
  });

  it("loads an alternative domain without code changes (AC-22)", () => {
    const d = loadDomain(tiny);
    expect(d.info.name).toBe("Tiny Test Shop");
    expect(d.kb.map((a) => a.id)).toEqual(["kb-001"]);
  });

  it("loads the routing table and refuses a fallback that is not a category (L1 AC-18)", () => {
    expect(loadDomain("standards-portal").routing.categories.map((c) => c.id)).toContain("billing");
    expect(loadDomain(tiny).routing.fallback).toBe("help");
    const dir = mkdtempSync(join(tmpdir(), "dom-"));
    cpSync(tiny, dir, { recursive: true });
    writeFileSync(join(dir, "routing.json"), JSON.stringify({ fallback: "nope", categories: [{ id: "a", label: "A", description: "a", queue: "q", queueLabel: "Q" }] }));
    expect(() => loadDomain(dir)).toThrow(/fallback/);
  });

  it("rejects duplicate KB ids", () => {
    const dir = mkdtempSync(join(tmpdir(), "dom-"));
    cpSync(tiny, dir, { recursive: true });
    writeFileSync(join(dir, "kb/kb-001-copy.md"), "---\nid: kb-001\ntitle: Dup\ntags: [x]\n---\nbody");
    expect(() => loadDomain(dir)).toThrow(/Duplicate KB article id: kb-001/);
  });

  it("refuses to start when the fixture folder is missing", () => {
    expect(() => loadDomain("/nonexistent/domain")).toThrow(/Domain fixture missing/);
  });

  it("parses front matter tags", () => {
    expect(parseArticle("---\nid: kb-002\ntitle: T\ntags: [a, b c]\n---\nBody", "f").tags).toEqual(["a", "b c"]);
  });
});
