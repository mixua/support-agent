import { describe, expect, it } from "vitest";
import { KbIndex } from "./search.js";
import { loadDomain } from "../domain/load.js";

const kb = new KbIndex(loadDomain().kb);
const top = (q: string) => kb.search(q, 3)[0]?.article.id;

describe("KB retrieval", () => {
  it.each([
    ["How many times can I download a PDF I bought?", "kb-003"],
    ["Can I share my PDF with a colleague?", "kb-007"],
    ["Can I return a printed copy for a refund?", "kb-008"],
    ["What is a redline version?", "kb-011"],
    ["My PDF viewer says the document is locked", "kb-012"],
  ])("%s → %s", (q, id) => expect(top(q)).toBe(id));

  it("keeps a close second article in the top 3 for the model to choose from", () => {
    const ids = kb.search("Can I get a refund for a standard I already downloaded?", 3).map((h) => h.article.id);
    expect(ids).toContain("kb-008");
  });

  it("returns nothing for an unrelated question", () => {
    expect(kb.search("What's the weather in Paris tomorrow?", 3)).toEqual([]);
  });
});
