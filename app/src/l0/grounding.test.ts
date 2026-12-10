import { describe, expect, it } from "vitest";
import { contentCheck } from "./grounding.js";
import { loadDomain } from "../domain/load.js";

const d = loadDomain();
const kb = (...ids: string[]) => ids.map((i) => d.kb.find((a) => a.id === i)!);
const extra = `${d.info.supportHours} ${d.info.name}`;

describe("grounding content check", () => {
  it("passes faithful and paraphrased answers (calibrated on live model answers)", () => {
    expect(contentCheck("Each single-user PDF license allows 3 downloads within 30 days of purchase, on up to 2 devices.", kb("kb-003"), extra).ok).toBe(true);
    expect(contentCheck("According to kb-003, you can download 3 times within 30 days.", kb("kb-003"), extra).ok).toBe(true);
    expect(contentCheck("Printed copies can be returned unopened within 30 days of delivery for a full refund. Please note that return shipping costs are the customer's responsibility, unless the item received is damaged or incorrect.", kb("kb-008"), extra).ok).toBe(true);
    expect(contentCheck("Our team is available Monday to Friday, 8:00-18:00 US Eastern.", kb("kb-015"), extra).ok).toBe(true);
  });

  it("drops numbers, amounts, e-mails, domains and codes the articles do not contain", () => {
    for (const a of ["PDFs allow 25 downloads.", "Refunds within 90 days.", "Pay $500 now.", "Mail me at a@evil.example.", "Go to evil.example.", "Use code MERIDIAN-100 for refunds."]) {
      const r = contentCheck(a, kb("kb-008"), extra);
      expect(r.ok, a).toBe(false);
    }
  });

  it("drops an answer with no digits whose words are mostly not in the article", () => {
    const r = contentCheck("Every purchase includes a free lifetime licence, share it with anyone", kb("kb-007"), extra);
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toMatch(/words/);
  });

  it("normalises thousands separators", () => {
    expect(contentCheck("Purchase orders apply to orders over $1000.", kb("kb-010"), extra).ok).toBe(true);
  });
});
