import { describe, expect, it } from "vitest";
import { loadDomain, type Order } from "../domain/load.js";
import type { CustomerRecords } from "../adapters/records.js";
import { investigate, ordersInScope } from "./investigate.js";

const domain = loadDomain();
const order = (id: string) => domain.orders.find((o) => o.id === id)!;
const recordsOf = (orders: Order[]): CustomerRecords => {
  const ids = new Set(orders.map((o) => o.id));
  const mine = <T extends { orderId: string | null }>(xs: T[]) => xs.filter((x) => x.orderId && ids.has(x.orderId));
  return { orders, payments: mine(domain.records.payments), licences: mine(domain.records.licences), events: mine(domain.records.events) };
};
const transcript = [{ role: "customer" as const, text: "charged twice", at: "2026-12-10T09:00:00Z" }];

describe("L2 investigation rules (AC-6, AC-8, AC-10)", () => {
  it("finds the duplicate charge and the missing licence on ORD-1006 with refs, timeline and ruled-out causes", () => {
    const orders = [order("ORD-1006"), order("ORD-1007")];
    const r = investigate(orders, recordsOf(orders), transcript);
    expect(r.findings.map((f) => f.kind)).toEqual(["duplicate_charge", "licence_missing"]);
    expect(r.ordersChecked).toEqual(["ORD-1006", "ORD-1007"]);
    const refs = new Set(r.evidence.map((e) => e.ref));
    for (const x of [...r.findings, ...r.ruledOut, ...r.hypotheses, ...r.nextSteps]) for (const ref of x.refs) expect(refs.has(ref)).toBe(true);
    // Evidence covers only the order with a finding; the clean order adds nothing.
    expect([...refs].some((x) => x === "ORD-1007" || x === "PAY-7690" || x === "LIC-5520")).toBe(false);
    expect(r.timeline.map((t) => t.at)).toEqual([...r.timeline.map((t) => t.at)].sort());
    expect(r.ruledOut.map((x) => x.cause)).toEqual(expect.arrayContaining(["Customer bought more than one copy", "Download limit reached", "Payment not received"]));
    expect(r.nextSteps[0]!.text).toMatch(/Refund duplicate payment PAY-7782/);
    expect(r.nextSteps.map((s) => s.text).join(" ")).toMatch(/Re-run licence provisioning for MS-120-PDF on ORD-1006/);
    expect(r.hypotheses.every((h) => h.by === "rules" && h.refs.length > 0)).toBe(true);
  });

  it("a clean order, or an order without payment records, is not an anomaly", () => {
    for (const id of ["ORD-1007", "ORD-1001", "ORD-1004"]) {
      const orders = [order(id)];
      const r = investigate(orders, recordsOf(orders), transcript);
      expect(r.findings).toEqual([]);
      expect(r.evidence).toEqual([]);
    }
  });

  it("two captures that add up to the order total are not a duplicate charge (split payment)", () => {
    const o = { ...order("ORD-1006"), total: 490 };
    const r = investigate([o], { ...recordsOf([o]), licences: [{ id: "LIC-X", orderId: o.id, customerId: o.customerId, sku: "MS-120-PDF", status: "active", issuedAt: "2026-12-09T16:03:00Z", downloadsUsed: 0, downloadsAllowed: 3 }] }, transcript);
    expect(r.findings).toEqual([]);
  });

  it("without the provisioning event the licence hypothesis is medium and still grounded", () => {
    const o = order("ORD-1006");
    const rec = recordsOf([o]);
    const r = investigate([o], { ...rec, events: [] }, transcript);
    const h = r.hypotheses.find((x) => /Provisioning never ran/.test(x.text));
    expect(h).toMatchObject({ likelihood: "medium" });
    expect(r.ruledOut.map((x) => x.cause)).not.toContain("Download limit reached");
  });

  it("AC-1: only orders from the last 90 days, newest 5", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const mk = (id: string, placedAt: string) => ({ ...order("ORD-1006"), id, placedAt });
    const recent = [mk("ORD-2001", "2026-12-01"), mk("ORD-2002", "2026-09-01"), mk("ORD-2003", "2026-11-30")];
    expect(ordersInScope(recent, now).map((o) => o.id)).toEqual(["ORD-2001", "ORD-2003"]);
    expect(ordersInScope(Array.from({ length: 8 }, (_, i) => mk(`ORD-30${i}0`, "2026-12-01")), now)).toHaveLength(5);
  });
});

describe("offline stand-in (AC-18)", () => {
  it("returns a brief from the findings and no extra hypotheses", async () => {
    const { OfflineProvider } = await import("../llm/offline.js");
    const res = await new OfflineProvider().complete({ system: "s", user: "u", promptVersion: "l2-v1", maxTokens: 100, context: { task: "l2_brief", message: "m", findings: ["ORD-1 charged twice"], hypotheses: ["double submit"] } });
    expect(JSON.parse(res.text)).toEqual({ brief: "Records show: ORD-1 charged twice. Most likely: double submit", hypotheses: [] });
  });
});
