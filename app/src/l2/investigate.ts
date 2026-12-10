import type { Evidence, Investigation, TranscriptTurn } from "../contracts/handoff.js";
import type { Order } from "../domain/load.js";
import type { CustomerRecords } from "../adapters/records.js";

/**
 * L2 investigation rules (SPEC-2026-12-10-l2-specialist-context AC-6, AC-8, AC-10). Pure code over
 * the customer's own records: findings, evidence, timeline, ruled-out causes, rule hypotheses, next
 * steps and internal open questions. No model, no customer text in any decision.
 */
export interface InvestigationResult {
  ordersChecked: string[];
  findings: Investigation["findings"];
  evidence: Evidence[];
  timeline: Investigation["timeline"];
  ruledOut: Investigation["ruledOut"];
  hypotheses: Investigation["hypotheses"];
  nextSteps: Investigation["nextSteps"];
  openQuestions: string[];
}

export const SYSTEMS_CHECKED = ["orders", "payments", "licences", "system log"];
const DIGITAL = new Set(["pdf", "subscription"]);
const PROVISION_FAIL = /^PROVISION_/;
const RESUBMIT = /RELOAD|RESUBMIT|DOUBLE_SUBMIT/;
const REFUSED = "LICENSE_NOT_ACTIVE";
const usd = (n: number, cur = "USD") => `${cur === "USD" ? "$" : cur + " "}${n.toFixed(2)}`;
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

export function investigate(orders: Order[], rec: CustomerRecords, transcript: TranscriptTurn[]): InvestigationResult {
  const r: InvestigationResult = { ordersChecked: orders.map((o) => o.id), findings: [], evidence: [], timeline: [], ruledOut: [], hypotheses: [], nextSteps: [], openQuestions: [] };
  const evidenceRefs = new Set<string>();
  const cite = (e: Evidence) => {
    if (evidenceRefs.has(e.ref)) return;
    evidenceRefs.add(e.ref);
    r.evidence.push({ ...e, excerpt: clip(e.excerpt, 480) });
  };

  for (const o of orders) {
    const captured = rec.payments.filter((p) => p.orderId === o.id && p.status === "captured").sort((a, b) => a.at.localeCompare(b.at));
    const licences = rec.licences.filter((l) => l.orderId === o.id);
    const events = rec.events.filter((e) => e.orderId === o.id).sort((a, b) => a.at.localeCompare(b.at));
    const sum = captured.reduce((s, p) => s + p.amount, 0);
    const before = r.findings.length;

    // duplicate_charge: more than one capture and more money than the order is worth.
    if (captured.length > 1 && sum > o.total + 0.005) {
      let running = 0;
      const keep = captured.filter((p) => (running += p.amount) <= o.total + 0.005);
      const extra = captured.filter((p) => !keep.includes(p));
      const resubmit = events.find((e) => RESUBMIT.test(e.code));
      r.findings.push({ kind: "duplicate_charge", title: `${o.id} charged ${captured.length} times: ${usd(sum)} captured for a ${usd(o.total)} order`, refs: [o.id, ...captured.map((p) => p.id)] });
      r.ruledOut.push(
        { cause: "Customer bought more than one copy", why: `${o.id} has ${o.items.length} line(s), quantity ${o.items.reduce((s, i) => s + i.qty, 0)}, total ${usd(o.total)}`, refs: [o.id] },
        { cause: "A pending authorisation that will drop off", why: `all ${captured.length} payments are captured, not pending`, refs: captured.map((p) => p.id) },
      );
      r.hypotheses.push(
        resubmit
          ? { text: `Checkout submitted the payment twice: ${resubmit.code} at ${resubmit.at} came just before ${extra.map((p) => p.id).join(", ")}.`, refs: [resubmit.id, ...extra.map((p) => p.id)], likelihood: "high", by: "rules" }
          : { text: `A second payment was captured for ${o.id} with no order change; most likely a double submission.`, refs: extra.map((p) => p.id), likelihood: "medium", by: "rules" },
      );
      for (const p of extra)
        r.nextSteps.push({ text: `Refund duplicate payment ${p.id} (${usd(p.amount, p.currency)}, ${p.method}); keep ${keep.map((k) => k.id).join(", ")} for ${o.id}.`, refs: [p.id, ...keep.map((k) => k.id), o.id] });
      r.openQuestions.push(`Payments: does ${resubmit ? resubmit.code : "the double submission"} affect other orders?`);
    }

    // licence_missing: a paid digital item without an active licence.
    const paidFirst = captured[0];
    if (paidFirst) {
      for (const item of o.items.filter((i) => DIGITAL.has(i.format))) {
        if (licences.some((l) => l.sku === item.sku && l.status === "active")) continue;
        const failed = events.find((e) => PROVISION_FAIL.test(e.code));
        const refused = events.filter((e) => e.code === REFUSED);
        r.findings.push({ kind: "licence_missing", title: `${o.id} is paid but has no active licence for ${item.sku}`, refs: [o.id, paidFirst.id, ...(failed ? [failed.id] : [])] });
        r.ruledOut.push(
          { cause: "Payment not received", why: `${paidFirst.id} captured ${usd(paidFirst.amount, paidFirst.currency)} at ${paidFirst.at}`, refs: [paidFirst.id] },
          { cause: "Order on another account", why: `${o.id} belongs to the signed-in customer`, refs: [o.id] },
        );
        if (refused.length)
          r.ruledOut.push(
            { cause: "Download limit reached", why: `the ${refused.length} refused download(s) say ${REFUSED}, not a limit; no licence exists to count downloads`, refs: refused.map((e) => e.id) },
            { cause: "Customer's browser or device", why: `the download service refused the request server-side (${REFUSED})`, refs: refused.map((e) => e.id) },
          );
        r.hypotheses.push(
          failed
            ? { text: `Licence provisioning failed (${failed.code} at ${failed.at}) and was not retried, so the paid order never got a licence${refused.length ? "; the download refusals follow from it" : ""}.`, refs: [failed.id, ...refused.map((e) => e.id)], likelihood: "high", by: "rules" }
            : { text: `Provisioning never ran for ${item.sku} on ${o.id} after payment.`, refs: [o.id, paidFirst.id], likelihood: "medium", by: "rules" },
        );
        r.nextSteps.push({ text: `Re-run licence provisioning for ${item.sku} on ${o.id} and confirm a test download succeeds.`, refs: [o.id, ...(failed ? [failed.id] : [])] });
        r.openQuestions.push(failed ? `Licensing: why was no retry scheduled after ${failed.code} on ${o.id}?` : `Licensing: why did provisioning not run for ${o.id}?`);
      }
    }

    if (r.findings.length === before) continue;
    // Evidence (every event of the order, so every ref above resolves) and timeline only for orders
    // with a finding: the packet stays about the problem.
    cite({ kind: "system_record", ref: o.id, excerpt: `${o.items.map((i) => `${i.qty} × ${i.title} (${i.sku})`).join(", ")}; total ${usd(o.total)}; status ${o.status}; placed ${o.placedAt}` });
    for (const p of captured) cite({ kind: "system_record", ref: p.id, excerpt: `payment ${p.status} ${usd(p.amount, p.currency)} for ${p.orderId} at ${p.at}, ${p.method}` });
    for (const l of licences) cite({ kind: "system_record", ref: l.id, excerpt: `licence ${l.sku} ${l.status}, downloads ${l.downloadsUsed}/${l.downloadsAllowed}` });
    r.timeline.push({ at: o.placedAt, event: `Order ${o.id} placed (${usd(o.total)})`, ref: o.id });
    for (const p of captured) r.timeline.push({ at: p.at, event: `Payment ${p.id} captured ${usd(p.amount, p.currency)}`, ref: p.id });
    for (const l of licences) r.timeline.push({ at: l.issuedAt, event: `Licence ${l.id} issued (${l.status})`, ref: l.id });
    for (const e of events) {
      cite({ kind: "log", ref: e.id, excerpt: `[${e.system}] ${e.code}: ${e.message}` });
      r.timeline.push({ at: e.at, event: `${e.system}: ${e.code}`, ref: e.id });
    }
  }

  if (r.findings.length) {
    // The customer's own words stay in the transcript; the timeline only marks when they wrote.
    for (const t of transcript.filter((t) => t.role === "customer"))
      r.timeline.push({ at: t.at, event: `Customer wrote to support: "${clip(t.text.replace(/\s+/g, " "), 70)}"`, ref: null });
    r.timeline.sort((a, b) => a.at.localeCompare(b.at));
    r.nextSteps.push({ text: "Reply to the customer on this ticket with the outcome. Everything needed is in this packet; no information is needed from the customer.", refs: [] });
  }
  return r;
}

/** Orders the investigation looks at: the customer's orders from the last 90 days, newest 5 (AC-1). */
export function ordersInScope(recent: Order[], now: Date): Order[] {
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);
  return recent.filter((o) => o.placedAt >= since).slice(0, 5);
}
