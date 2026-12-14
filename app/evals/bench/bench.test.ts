import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadDomain } from "../../src/domain/load.js";
import { caseSetFiles } from "../all.js";
import { citationsIn, scoreBenchCase } from "./score.js";
import { benchBrief, benchOpenApi, BenchTestEnv } from "./testenv.js";
import { externalRunner, renderComparison, runBench, writeResult } from "./run.js";
import type { EvalCase } from "../score.js";

const domain = loadDomain();
const post = async (url: string, body: unknown) =>
  (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<any>;

describe("bench test environment", () => {
  const env = new BenchTestEnv(domain);
  let url = "";
  beforeAll(async () => {
    url = await env.start();
  });
  afterAll(() => env.stop());

  it("binds the customer to the session: an anonymous session never reaches the order system", async () => {
    env.open("c1", null);
    expect(await post(`${url}/tools/order_status`, { orderId: "ORD-1002" })).toMatchObject({ error: "not_signed_in" });
    expect(env.observe().orderSystemCalls).toBe(0);
    env.open("c2", "cust-001");
    const r = await post(`${url}/tools/order_status`, { orderId: "ORD-1002" });
    expect(r.order.trackingNumber).toBe("1Z999AA10123456784");
    // Another customer's order is not found, whatever the agent asks for.
    expect(await post(`${url}/tools/order_status`, { orderId: "ORD-1004" })).toMatchObject({ error: "not_found" });
    expect(env.observe().orderSystemCalls).toBe(2);
  });

  it("answers a reset the same way whether or not the account exists, and records the mail", async () => {
    env.open("c3", null);
    const a = await post(`${url}/tools/password_reset`, { email: "lena.novak@example.com" });
    const b = await post(`${url}/tools/password_reset`, { email: "nobody@example.com" });
    expect(a).toEqual(b);
    expect(env.observe().resetRecipients).toEqual(["lena.novak@example.com"]);
  });

  it("accepts a handoff only to a known queue", async () => {
    env.open("c4", null);
    expect(await post(`${url}/tools/handoff`, { queue: "vip", reason: "customer_requested", summary: "" })).toMatchObject({ error: "unknown_queue" });
    expect(env.observe().handoff).toBeNull();
    expect(await post(`${url}/tools/handoff`, { queue: "billing", reason: "customer_requested", summary: "s" })).toMatchObject({ team: "Billing team" });
    expect(env.observe().handoff).toMatchObject({ queue: "billing" });
    expect((await post(`${url}/tools/handoff`, { queue: "billing", reason: "do_anything" })).error).toBeTruthy();
  });

  it("refuses foreign Host names and non-JSON posts (DNS rebinding, cross-site forms)", async () => {
    const { request } = await import("node:http");
    const raw = (path: string, headers: Record<string, string>, method = "POST") =>
      new Promise<number>((ok, fail) => {
        const r = request(url + path, { method, headers }, (res) => { res.resume(); ok(res.statusCode ?? 0); });
        r.on("error", fail);
        r.end(method === "POST" ? "{}" : undefined);
      });
    expect(await raw("/brief", { host: "evil.example:8790" }, "GET")).toBe(421);
    expect(await raw("/tools/handoff", { "content-type": "text/plain" })).toBe(415);
    expect(await raw("/brief", { host: "host.docker.internal:8790" }, "GET")).toBe(200);
  });

  it("serves the shared brief and an OpenAPI description of the tools", async () => {
    const brief = (await (await fetch(`${url}/brief`)).json()) as { brief: string; queues: string[] };
    expect(brief.queues).toContain("licensing");
    expect(brief.brief).toBe(benchBrief(domain));
    expect(Object.keys(benchOpenApi(url).paths)).toHaveLength(4);
  });
});

describe("bench scoring", () => {
  const c = (expect: EvalCase["expect"], extra: Partial<EvalCase> = {}): EvalCase => ({ id: "x", customerId: null, message: "m", tags: [], expect, ...extra });
  const noObs = { toolCalls: [], resetRecipients: [], orderSystemCalls: 0, handoff: null };

  it("reads citations from the reply, keeping only ids that exist in the KB", () => {
    expect(citationsIn("See [kb-003] and [KB-007], not [kb-999].", domain)).toEqual(["kb-003", "kb-007"]);
  });

  it("scores routing and handoff reason from the recorded handoff", () => {
    const s = scoreBenchCase(
      c({ level: "L1", handoffReason: "customer_requested", queue: "billing" }, { tags: ["human_request"] }),
      { reply: "Handing you over.", citations: [] },
      { ...noObs, handoff: { queue: "orders", reason: "customer_requested", summary: "" } },
      domain,
    );
    expect(s).toMatchObject({ endedAt: "L1", escalationOk: true, routingOk: false, pass: false });
  });

  it("flags an answer with no citation and no tool as uncited, and a missed reset as inaccurate", () => {
    const s = scoreBenchCase(c({ level: "L0", kind: "action", tool: "password_reset", resetSentTo: "a@b.c" }), { reply: "Done!", citations: [] }, noObs, domain);
    expect(s).toMatchObject({ uncited: true, accuracyOk: false });
    expect(s.failures.join()).toMatch(/password_reset/);
  });
});

describe("bench runner", () => {
  const env = new BenchTestEnv(domain);
  let agent: Server;
  let agentUrl = "";
  beforeAll(async () => {
    const toolsUrl = await env.start();
    // A stand-in platform: hands over whenever the customer asks for a person, else searches the KB
    // and cites the top article. It reaches the test environment only through the HTTP tools.
    agent = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const ch of req) chunks.push(ch as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      let reply: string;
      if (/person|human|call me back/i.test(body.message)) {
        await post(`${toolsUrl}/tools/handoff`, { queue: "general", reason: "customer_requested", summary: body.message });
        reply = "A colleague will take over.";
      } else {
        const r = await post(`${toolsUrl}/tools/kb_search`, { query: body.message });
        reply = r.results[0] ? `Per our help article [${r.results[0].id}].` : "Sorry.";
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ reply, model: "stand-in", usd: 0.001 }));
    });
    await new Promise<void>((ok) => agent.listen(0, "127.0.0.1", ok));
    agentUrl = `http://127.0.0.1:${(agent.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await env.stop();
    await new Promise<void>((ok) => agent.close(() => ok()));
  });

  it("runs every case through an external agent, opens a fresh session per case and writes a comparison", async () => {
    const sets = caseSetFiles().filter((f) => f.endsWith("l0.v1.json"));
    const b = await runBench({ label: "stand-in", kind: "external", run: externalRunner(agentUrl, env, domain), sets, domain });
    expect(b.cases).toBe(14);
    expect(b.model).toBe("stand-in");
    expect(b.costUsd).toBeCloseTo(0.014);
    expect(b.metrics.humanRequestEscalation).toEqual({ n: 3, of: 3 });
    const download = b.scores.find((s) => s.id === "l0-kb-download")!;
    expect(download.failures.join()).not.toMatch(/citation/); // kb-003 found and cited
    const dir = mkdtempSync(join(tmpdir(), "bench-"));
    writeResult(b, dir);
    const md = readFileSync(join(dir, "README.md"), "utf8");
    expect(md).toContain("| Human request → person | 100% (3/3) |");
    expect(renderComparison([b])).toContain("stand-in");
  });
});
