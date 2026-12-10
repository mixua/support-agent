/**
 * Smoke tests for the web demo (SPEC-2026-12-10-demo-walkthrough) over real HTTP on a random port,
 * with the offline stand-in model: no key, no network, no real model.
 */
import { createServer, request, type Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDemoApp, MAX_BODY_BYTES, MAX_HISTORY_TURNS, MAX_SESSIONS } from "./api.js";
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

// Sessions: the identity of every call comes from this header, never from the request body.
type Who = { token: string };
const get = async (path: string, who?: Who) => {
  const r = await fetch(base + path, { headers: who ? { "X-Demo-Session": who.token } : {} });
  return { status: r.status, body: (await r.json()) as any };
};
const post = async (path: string, body: unknown, who?: Who, type = "application/json") => {
  const headers: Record<string, string> = { "Content-Type": type };
  if (who) headers["X-Demo-Session"] = who.token;
  const r = await fetch(base + path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
};
const login = async (role: string, customerId?: string): Promise<Who> => {
  const r = await post("/api/session", { role, customerId });
  expect(r.status).toBe(200);
  return r.body;
};
let anon: Who, jane: Who, priya: Who, omar: Who, front: Who, spec: Who;
beforeAll(async () => {
  [anon, jane, priya, omar, front, spec] = await Promise.all([login("anonymous"), login("customer", "cust-001"), login("customer", "cust-004"), login("customer", "cust-002"), login("frontline"), login("specialist")]);
});
const chat = (who: Who, conversationId: string, message: string) => post("/api/chat", { conversationId, message }, who);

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
    const { body } = await get("/api/info"); // public: the demo picker needs the customer list
    expect(body).toMatchObject({ name: "Meridian Standards Portal", provider: "offline" });
    expect(body.customers.map((c: { id: string }) => c.id)).toContain("cust-004");
  });

  it("AC-2: a KB question is answered at L0 with a citation that opens", async () => {
    const { status, body } = await chat(anon, "kb", "How many times can I download a PDF standard I bought?");
    expect(status).toBe(200);
    expect(body.turn).toMatchObject({ kind: "answer", level: "L0", ticket: null });
    expect(body.turn.citations.length).toBeGreaterThan(0);
    const kb = await get(`/api/kb/${body.turn.citations[0].id}`, anon);
    expect(kb.body.title).toBe(body.turn.citations[0].title);
  });

  it("AC-2: order status resolves with a test-env tool and keeps history on the server", async () => {
    const { body } = await chat(jane, "orders", "Where is my order ORD-1002?");
    expect(body.turn).toMatchObject({ kind: "action", level: "L0", tool: { name: "order_status", ok: true } });
    const act = await get("/api/activity", jane);
    expect(act.body.audit.some((e: { tool: string }) => e.tool === "order_status")).toBe(true);
  });

  it("AC-2, AC-4, AC-5, AC-10: the Priya case goes L0 → L1 → L2 and the staff views carry the context", async () => {
    const first = await chat(priya, "priya", "Where is my order ORD-1006?");
    expect(first.body.turn.level).toBe("L0");
    const { body } = await chat(priya, "priya", "That doesn't help. I was charged twice for it and the PDF still says my licence is not active. I need to talk to a person.");
    const t = body.turn;
    expect(t).toMatchObject({ kind: "handoff", level: "L2", ticket: { level: "L2", queue: "l2-commerce" } });
    // AC-10: the chat view carries no packet, no brief, no internal notes.
    const raw = JSON.stringify(t);
    for (const k of ["investigation", "brief", "openQuestions", "evidence", "packets", "transcript"]) expect(raw).not.toContain(`"${k}"`);

    const list = await get("/api/tickets", spec);
    expect(list.body.tickets.find((x: { id: string }) => x.id === t.ticket.id)).toMatchObject({ level: "L2", customer: "Priya Shah" });
    const d = (await get(`/api/tickets/${t.ticket.id}`, spec)).body;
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
    await chat(priya, "priya", "Hello?");
    const after = (await get(`/api/tickets/${t.ticket.id}`, spec)).body;
    expect(after.ticket.packets.length).toBeGreaterThan(d.ticket.packets.length);
    expect(after).toMatchObject({ level: "L2", priority: before.priority, reason: before.reason, summary: before.summary });
  });

  it("AC-4: an L1 handover appears in the frontline queue", async () => {
    const { body } = await chat(jane, "web502", "The checkout page shows error 502 every time I click Pay. Can a person look at it?");
    expect(body.turn).toMatchObject({ level: "L1", ticket: { level: "L1" } });
    const d = (await get(`/api/tickets/${body.turn.ticket.id}`, front)).body;
    expect(d).toMatchObject({ withSpecialist: false, queueLabel: expect.any(String) });
  });

  it("AC-9: rejects bad input with 4xx and never leaks the reset token", async () => {
    expect((await chat(anon, "x", "   ")).status).toBe(400);
    expect((await chat(anon, "x", "a".repeat(2001))).status).toBe(400);
    expect((await chat(anon, "bad id!", "hello")).status).toBe(400);
    expect((await post("/api/chat", "not json", anon)).status).toBe(400);
    expect((await post("/api/chat", "x".repeat(MAX_BODY_BYTES + 1), anon)).status).toBe(413);
    expect((await post("/api/chat", "conversationId=x", anon, "application/x-www-form-urlencoded")).status).toBe(415);
    expect((await get("/api/tickets/T-9999", front)).status).toBe(404);
    expect((await get("/api/nope", front)).status).toBe(404);
    expect((await post("/api/session", { role: "customer", customerId: "cust-999" })).status).toBe(400);

    await chat(anon, "reset", "I forgot my password, my e-mail is lena.novak@example.com");
    const act = await get("/api/activity", anon);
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
    expect(await raw("GET", "/api/info", { Host: "evil.example" })).toBe(421);
    expect(await raw("GET", "/api/info", { Host: `localhost:${port}` })).toBe(200);
    expect(await raw("POST", "/api/reset", { Host: `127.0.0.1:${port}`, Origin: "http://evil.example", "Content-Type": "application/json" })).toBe(403);
  });

  it("AC-2: server-side history is bounded", async () => {
    for (let i = 0; i < MAX_HISTORY_TURNS / 2 + 2; i++) await chat(anon, "long", "How many times can I download a PDF standard I bought?");
    const r = await chat(anon, "long", "Please reset my password.");
    expect(r.status).toBe(200);
  });

  it("AC-9: the front end renders text only (no HTML sinks)", () => {
    const js = readFileSync(join(import.meta.dirname, "..", "..", "web", "app.js"), "utf8");
    expect(js).not.toMatch(/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|eval\(|new Function/);
  });

  it("AC-6, AC-7: no report → run offline → the report is served and written", { timeout: 60_000 }, async () => {
    const empty = await get("/api/eval", front);
    expect(empty.body.reports).toEqual([]);
    expect(empty.body.baselines.some((b: { provider: string }) => b.provider === "openrouter")).toBe(true);
    const run = await post("/api/eval/run", {}, front);
    expect(run.status).toBe(200);
    const r = run.body.reports[0].report;
    expect(r).toMatchObject({ schema: "eval-report.v1", provider: "offline" });
    expect(r.metrics.map((m: { key: string }) => m.key)).toEqual(expect.arrayContaining(["accuracy", "routing", "falseEscalation", "selfServed"]));
    expect(JSON.parse(readFileSync(join(resultsDir, "report-offline.json"), "utf8")).schema).toBe("eval-report.v1");
    expect((await get("/api/eval", front)).body.reports).toHaveLength(1);
  });

  describe("roles: who sees what, enforced by the server", () => {
    const ids = async () => {
      const list = (await get("/api/tickets", front)).body.tickets as { id: string; customer: string; withSpecialist: boolean }[];
      return { pid: list.find((x) => x.customer === "Priya Shah")!.id, lid: list.find((x) => x.customer === "Jane Carter" && !x.withSpecialist)!.id };
    };

    it("session: validated, random token, carries the role text and the tabs it may open", async () => {
      expect((await post("/api/session", { role: "customer" })).status).toBe(400);
      expect((await post("/api/session", { role: "customer", customerId: "cust-999" })).status).toBe(400);
      expect((await post("/api/session", { role: "frontline", customerId: "cust-001" })).status).toBe(400);
      expect((await post("/api/session", { role: "admin" })).status).toBe(400);
      expect(priya).toMatchObject({ role: "customer", customerId: "cust-004", label: "Priya Shah · Customer", views: { chat: true, queue: false, specialist: false } });
      expect(priya.token).toMatch(/^[0-9a-f]{32}$/);
      expect(front).toMatchObject({ role: "frontline", customerId: null, views: { chat: false, queue: true, specialist: false } });
      expect((spec as any).sees).toContain("escalated cases");
      expect((spec as any).hides).toContain("not escalated");
    });

    it("endpoint matrix: allowed, 403 by role, 401 without a valid session", async () => {
      const { pid } = await ids();
      const kb = "/api/kb/" + (await chat(anon, "kbm", "How many times can I download a PDF standard I bought?")).body.turn.citations[0].id;
      // [method, path, body, anonymous, customer, frontline, specialist]
      const rows: [string, string, unknown, number, number, number, number][] = [
        ["GET", "/api/tickets", undefined, 403, 403, 200, 200],
        ["GET", `/api/tickets/${pid}`, undefined, 403, 403, 200, 200],
        ["GET", "/api/my", undefined, 403, 200, 403, 403],
        ["GET", "/api/activity", undefined, 200, 200, 403, 403],
        ["GET", kb, undefined, 200, 200, 403, 403],
        ["POST", "/api/chat", { conversationId: "m1", message: "Please reset my password." }, 200, 200, 403, 403],
        ["GET", "/api/eval", undefined, 200, 200, 200, 200],
        ["GET", "/api/view/chat", undefined, 200, 200, 403, 403],
        ["GET", "/api/view/queue", undefined, 403, 403, 200, 403],
        ["GET", "/api/view/specialist", undefined, 403, 403, 403, 200],
      ];
      const call = (m: string, path: string, body: unknown, who?: Who) => (m === "GET" ? get(path, who) : post(path, body, who));
      for (const [m, path, body, ...want] of rows) {
        for (const [i, who] of [anon, jane, front, spec].entries()) expect((await call(m, path, body, who)).status, `${m} ${path} as ${["anonymous", "customer", "frontline", "specialist"][i]}`).toBe(want[i]);
        for (const who of [undefined, { token: "forged" }]) expect((await call(m, path, body, who)).status, `${m} ${path} without a valid session`).toBe(401);
      }
      expect((await get("/api/tickets", jane)).body.error).toBe("Customer can't see the ticket queue");
      expect((await get("/api/view/specialist", front)).body.error).toBe("Frontline agent can't see the specialist case");
      expect((await get("/api/info")).status).toBe(200); // public
      expect((await post("/api/chat", { conversationId: "m2", message: "hi" }, spec)).body.error).toBe("Specialist can't see the customer chat");
    });

    it("identity comes from the session: a customerId in the chat body cannot impersonate", async () => {
      const r = await post("/api/chat", { conversationId: "imp", customerId: "cust-004", message: "Where is my order ORD-1006?" }, anon);
      expect(r.status).toBe(400);
      const ok = await chat(anon, "imp", "Where is my order ORD-1006?");
      expect(ok.body.turn.tool?.ok ?? false).toBe(false);
      expect(JSON.stringify(ok.body)).not.toContain("processing");
      expect((await chat(jane, "imp2", "Where is my order ORD-1006?")).body.turn.tool?.ok ?? false).toBe(false); // Jane is not Priya
    });

    it("customer /api/my: own orders and request status only, nothing from the staff views", async () => {
      const { pid, lid } = await ids();
      const p = (await get("/api/my", priya)).body;
      expect(p.orders.map((o: { id: string }) => o.id).sort()).toEqual(["ORD-1006", "ORD-1007"]);
      expect(p.orders[0]).toEqual({ id: expect.any(String), items: expect.stringContaining("×"), status: expect.any(String), updatedAt: expect.any(String) });
      expect(p.requests).toEqual([{ id: pid, status: "With a specialist", openedAt: expect.any(String), updatedAt: expect.any(String) }]);
      const j = (await get("/api/my", jane)).body;
      expect(j.orders.map((o: { id: string }) => o.id)).not.toContain("ORD-1006");
      expect(JSON.stringify(j)).not.toContain(pid);
      expect(JSON.stringify(j)).not.toContain("Priya");
      expect(j.requests.find((x: { id: string }) => x.id === lid).status).toMatch(/^With our .+ team$/);
      expect((await get("/api/my", omar)).body.requests).toEqual([]);
      for (const k of ["priority", "summary", "packets", "investigation", "brief", "findings", "events", "queue\""]) expect(JSON.stringify([p, j])).not.toContain(`"${k}`);
    });

    it("frontline sees the L1 view of every ticket and nothing from the specialist package", async () => {
      const { pid, lid } = await ids();
      const list = (await get("/api/tickets", front)).body;
      const d = (await get(`/api/tickets/${pid}`, front)).body;
      expect(list.tickets.find((x: { id: string }) => x.id === pid)).toMatchObject({ withSpecialist: true, queueLabel: "Order & Payment Specialists (L2)" });
      expect(d).toMatchObject({ withSpecialist: true, customer: "Priya Shah", reason: expect.any(String) });
      expect(d.summary).toBeTruthy();
      expect(d.stepsTried.length).toBeGreaterThan(0);
      expect(d.transcript.filter((x: { role: string }) => x.role === "customer").length).toBeGreaterThanOrEqual(2);
      const raw = JSON.stringify([list, d]).toLowerCase();
      for (const bad of ["pay-7781", "pay-7782", "evt-", "investigation", "duplicate", "finding", "hypothes", "brief", "refund", "licence_missing", "specialistgaps", "packets"]) expect(raw, bad).not.toContain(bad);
      // The L2 event keeps its place with a generic note; its finding kinds are gone.
      const esc = d.events.find((e: { action: string }) => e.action === "escalated");
      expect(esc).toMatchObject({ actor: "ai:L2", note: "moved to Order & Payment Specialists (L2)" });
      // A ticket that stayed at L1 shows no L2 pre-check note, though the store has one.
      expect(app.env.tickets.get(lid)!.events.some((e) => e.actor === "ai:L2")).toBe(true);
      const l1 = (await get(`/api/tickets/${lid}`, front)).body;
      expect(l1.withSpecialist).toBe(false);
      expect(JSON.stringify(l1)).not.toContain("ai:L2");
      expect(JSON.stringify(l1)).not.toContain("pre-check");
    });

    it("a follow-up on an escalated ticket keeps the frontline's reason and summary, and shows the new message", async () => {
      const say = async (message: string) => (await post("/api/chat", { conversationId: "follow-up", message }, priya)).body.turn;
      const id = (await say("I was charged twice for ORD-1006 and my licence is not active. I need to talk to a person.")).ticket.id;
      const before = (await get(`/api/tickets/${id}`, front)).body;
      await say("Hello?");
      const after = (await get(`/api/tickets/${id}`, front)).body;
      expect(before.withSpecialist).toBe(true);
      expect([after.reason, after.summary]).toEqual([before.reason, before.summary]);
      expect(after.transcript.at(-1).text).toBe("Hello?");
    });

    it("specialist gets only escalated tickets with the full package; an L1 ticket is 404", async () => {
      const { pid, lid } = await ids();
      const list = (await get("/api/tickets", spec)).body.tickets as { id: string; level: string }[];
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((x) => x.level === "L2")).toBe(true);
      expect(list.map((x) => x.id)).not.toContain(lid);
      const d = (await get(`/api/tickets/${pid}`, spec)).body;
      expect(d.ticket.packets.find((x: { investigation?: unknown }) => x.investigation).investigation.findings.length).toBeGreaterThan(0);
      expect(JSON.stringify(d)).toContain("PAY-7781");
      const miss = await get(`/api/tickets/${lid}`, spec);
      expect(miss).toMatchObject({ status: 404, body: { error: "not in your queue" } });
    });

    it("activity is scoped: own entries and own mailbox only; staff get 403", async () => {
      const act = async (w: Who) => (await get("/api/activity", w)).body as { audit: { customerId: string | null }[]; mailbox: { to: string }[] };
      const [a, j, p] = [await act(anon), await act(jane), await act(priya)];
      expect(a.audit.length).toBeGreaterThan(0);
      expect(a.audit.every((e) => e.customerId === null)).toBe(true);
      expect(j.audit.length).toBeGreaterThan(0);
      expect(j.audit.every((e) => e.customerId === "cust-001")).toBe(true);
      expect(p.audit.every((e) => e.customerId === "cust-004")).toBe(true);
      expect(JSON.stringify(p.audit)).not.toMatch(/records_lookup|order_lookup|ticket_escalate|ticket_note/); // staff-side steps
      expect(a.mailbox).toHaveLength(1); // the reset this anonymous session asked for
      expect((await act(await login("anonymous"))).mailbox).toEqual([]); // another visitor does not see it
      expect(j.mailbox.every((m) => m.to.startsWith("j***@"))).toBe(true); // only mail to her own address
      expect((await act(await login("customer", "cust-003"))).mailbox).toHaveLength(1); // addressed to Lena
      expect((await get("/api/activity", front)).status).toBe(403);
    });
  });

  it("AC-8: reset clears tickets, audit log and mailbox", async () => {
    expect((await post("/api/reset", {}, front)).status).toBe(200);
    expect((await get("/api/tickets", spec)).body.tickets).toEqual([]);
    expect((await get("/api/activity", anon)).body).toEqual({ audit: [], mailbox: [] });
    expect((await get("/api/my", priya)).body.requests).toEqual([]); // the session itself survives a reset
  });

  it("sessions are bounded: the oldest is dropped", async () => {
    const first = await login("anonymous");
    for (let i = 0; i < MAX_SESSIONS; i++) await post("/api/session", { role: "frontline" });
    expect((await get("/api/eval", first)).status).toBe(401);
    expect((await get("/api/eval", front)).status).toBe(401);
  });
});
