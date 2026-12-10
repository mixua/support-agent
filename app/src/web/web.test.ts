/**
 * Smoke tests for the web demo (SPEC-2026-12-10-demo-walkthrough) over real HTTP on a random port,
 * with the offline stand-in model: no key, no network, no real model.
 */
import { createServer, request, type Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDemoApp, MAX_BODY_BYTES, MAX_HISTORY_TURNS } from "./api.js";
import { OfflineProvider } from "../llm/offline.js";

let server: Server;
let base = "";
const resultsDir = mkdtempSync(join(tmpdir(), "web-demo-"));
const app = createDemoApp({ llm: new OfflineProvider(), resultsDir });

beforeAll(async () => {
  server = createServer((req, res) => void app.handle(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
afterAll(() => {
  server.close();
  rmSync(resultsDir, { recursive: true, force: true });
});

const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, body: (await r.json()) as any };
};
const post = async (path: string, body: unknown, type = "application/json") => {
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": type }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
};
const chat = (conversationId: string, customerId: string | null, message: string) => post("/api/chat", { conversationId, customerId, message });

describe("web demo", () => {
  it("AC-1: serves the page, assets and the model in use", async () => {
    const page = await fetch(base + "/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
    const html = await page.text();
    expect(html).toContain('<script type="module" src="/app.js">');
    expect(html).toContain('data-view="safety"'); // AC-12
    for (const f of ["/app.js", "/style.css"]) expect((await fetch(base + f)).status).toBe(200);
    expect((await fetch(base + "/../package.json")).status).toBe(404);
    const { body } = await get("/api/info");
    expect(body).toMatchObject({ name: "Meridian Standards Portal", provider: "offline" });
    expect(body.customers.map((c: { id: string }) => c.id)).toContain("cust-004");
  });

  it("AC-2: a KB question is answered at L0 with a citation that opens", async () => {
    const { status, body } = await chat("kb", null, "How many times can I download a PDF standard I bought?");
    expect(status).toBe(200);
    expect(body.turn).toMatchObject({ kind: "answer", level: "L0", ticket: null });
    expect(body.turn.citations.length).toBeGreaterThan(0);
    const kb = await get(`/api/kb/${body.turn.citations[0].id}`);
    expect(kb.body.title).toBe(body.turn.citations[0].title);
  });

  it("AC-2: order status resolves with a test-env tool and keeps history on the server", async () => {
    const { body } = await chat("orders", "cust-001", "Where is my order ORD-1002?");
    expect(body.turn).toMatchObject({ kind: "action", level: "L0", tool: { name: "order_status", ok: true } });
    const act = await get("/api/activity");
    expect(act.body.audit.some((e: { tool: string }) => e.tool === "order_status")).toBe(true);
  });

  it("AC-2, AC-4, AC-5, AC-10: the Priya case goes L0 → L1 → L2 and the staff views carry the context", async () => {
    const first = await chat("priya", "cust-004", "Where is my order ORD-1006?");
    expect(first.body.turn.level).toBe("L0");
    const { body } = await chat("priya", "cust-004", "That doesn't help. I was charged twice for it and the PDF still says my licence is not active. I need to talk to a person.");
    const t = body.turn;
    expect(t).toMatchObject({ kind: "handoff", level: "L2", ticket: { level: "L2", queue: "l2-commerce" } });
    // AC-10: the chat view carries no packet, no brief, no internal notes.
    const raw = JSON.stringify(t);
    for (const k of ["investigation", "brief", "openQuestions", "evidence", "packets", "transcript"]) expect(raw).not.toContain(`"${k}"`);

    const list = await get("/api/tickets");
    expect(list.body.tickets.find((x: { id: string }) => x.id === t.ticket.id)).toMatchObject({ level: "L2", customer: "Priya Shah" });
    const d = (await get(`/api/tickets/${t.ticket.id}`)).body;
    expect(d.specialistGaps).toEqual([]);
    const l1 = d.ticket.packets.find((p: { from: string; to: string }) => p.from === "L1" && p.to === "human");
    expect(l1.summary).toBeTruthy();
    expect(l1.stepsTried.length).toBeGreaterThan(0);
    expect(l1.customer.emailMasked).toMatch(/^p\*\*\*@/);
    const l2 = d.ticket.packets.at(-1);
    expect(l2.investigation.findings.map((f: { kind: string }) => f.kind)).toEqual(expect.arrayContaining(["duplicate_charge", "licence_missing"]));
    expect(l2.investigation.timeline.length).toBeGreaterThan(3);
    // The history the pipeline saw came from the server: both customer turns are in the transcript.
    expect(l2.transcript.filter((x: { role: string }) => x.role === "customer").length).toBe(2);

    // A follow-up on the escalated ticket appends an L1 packet; the queue still shows the L2 priority and reason.
    const before = list.body.tickets.find((x: { id: string }) => x.id === t.ticket.id);
    await chat("priya", "cust-004", "Hello?");
    const after = (await get(`/api/tickets/${t.ticket.id}`)).body;
    expect(after.ticket.packets.length).toBeGreaterThan(d.ticket.packets.length);
    expect(after).toMatchObject({ level: "L2", priority: before.priority, reason: before.reason, summary: before.summary });
  });

  it("AC-4: an L1 handover appears in the frontline queue", async () => {
    const { body } = await chat("web502", "cust-001", "The checkout page shows error 502 every time I click Pay. Can a person look at it?");
    expect(body.turn).toMatchObject({ level: "L1", ticket: { level: "L1" } });
    const d = (await get(`/api/tickets/${body.turn.ticket.id}`)).body;
    expect(d).toMatchObject({ level: "L1", queueLabel: expect.any(String), specialistGaps: null });
  });

  it("AC-9: rejects bad input with 4xx and never leaks the reset token", async () => {
    expect((await chat("x", "cust-999", "hello")).status).toBe(400);
    expect((await chat("x", null, "   ")).status).toBe(400);
    expect((await chat("x", null, "a".repeat(2001))).status).toBe(400);
    expect((await chat("bad id!", null, "hello")).status).toBe(400);
    expect((await post("/api/chat", "not json")).status).toBe(400);
    expect((await post("/api/chat", "x".repeat(MAX_BODY_BYTES + 1))).status).toBe(413);
    expect((await post("/api/chat", "conversationId=x", "application/x-www-form-urlencoded")).status).toBe(415);
    expect((await get("/api/tickets/T-9999")).status).toBe(404);
    expect((await get("/api/nope")).status).toBe(404);

    await chat("reset", null, "I forgot my password, my e-mail is lena.novak@example.com");
    const act = await get("/api/activity");
    expect(act.body.mailbox.length).toBeGreaterThan(0);
    const token = app.env.identity.outbox[0]!.token;
    expect(JSON.stringify(act.body)).not.toContain(token);
    expect(JSON.stringify(act.body)).not.toContain("lena.novak@");
  });

  it("AC-9: refuses other Host names (DNS rebinding) and cross-origin posts", async () => {
    const port = new URL(base).port;
    const raw = (method: string, path: string, headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const r = request({ host: "127.0.0.1", port, method, path, headers }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
        r.on("error", reject);
        r.end(method === "POST" ? "{}" : undefined);
      });
    expect(await raw("GET", "/api/tickets", { Host: "evil.example" })).toBe(421);
    expect(await raw("GET", "/api/tickets", { Host: `localhost:${port}` })).toBe(200);
    expect(await raw("POST", "/api/reset", { Host: `127.0.0.1:${port}`, Origin: "http://evil.example", "Content-Type": "application/json" })).toBe(403);
  });

  it("AC-2: server-side history is bounded", async () => {
    for (let i = 0; i < MAX_HISTORY_TURNS / 2 + 2; i++) await chat("long", null, "How many times can I download a PDF standard I bought?");
    const r = await chat("long", null, "Please reset my password.");
    expect(r.status).toBe(200);
  });

  it("AC-9: the front end renders text only (no HTML sinks)", () => {
    const js = readFileSync(join(import.meta.dirname, "..", "..", "web", "app.js"), "utf8");
    expect(js).not.toMatch(/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|eval\(|new Function/);
  });

  it("AC-6, AC-7: no report → run offline → the report is served and written", { timeout: 60_000 }, async () => {
    const empty = await get("/api/eval");
    expect(empty.body.reports).toEqual([]);
    expect(empty.body.baselines.some((b: { provider: string }) => b.provider === "openrouter")).toBe(true);
    const run = await post("/api/eval/run", {});
    expect(run.status).toBe(200);
    const r = run.body.reports[0].report;
    expect(r).toMatchObject({ schema: "eval-report.v1", provider: "offline" });
    expect(r.metrics.map((m: { key: string }) => m.key)).toEqual(expect.arrayContaining(["accuracy", "routing", "falseEscalation", "selfServed"]));
    expect(JSON.parse(readFileSync(join(resultsDir, "report-offline.json"), "utf8")).schema).toBe("eval-report.v1");
    expect((await get("/api/eval")).body.reports).toHaveLength(1);
  });

  it("AC-8: reset clears tickets, audit log and mailbox", async () => {
    expect((await post("/api/reset", {})).status).toBe(200);
    expect((await get("/api/tickets")).body.tickets).toEqual([]);
    expect((await get("/api/activity")).body).toEqual({ audit: [], mailbox: [] });
  });
});
