import { describe, expect, it } from "vitest";
import { OpenRouterProvider, SpendGuard } from "./openrouter.js";
import { OfflineProvider } from "./offline.js";
import { DEFAULT_LLM_BUDGET_USD, selectProvider } from "./select.js";
import type { LLMRequest } from "./provider.js";

const req: LLMRequest = {
  system: "s", user: "u", promptVersion: "l0-v1", maxTokens: 100,
  context: { message: "hi", signedIn: false, articles: [], retrievalScores: {} },
};

describe("LLM providers", () => {
  it("OpenRouter maps usage and cost, and sends JSON mode", async () => {
    let body: any;
    const fake = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({
        model: "anthropic/claude-haiku-4.5",
        choices: [{ message: { content: '{"intent":"other"}' } }],
        usage: { prompt_tokens: 812, completion_tokens: 40, cost: 0.00101 },
      }));
    }) as unknown as typeof fetch;
    const res = await new OpenRouterProvider("k", undefined, fake).complete(req);
    expect(res).toMatchObject({ tokensIn: 812, tokensOut: 40, usd: 0.00101, text: '{"intent":"other"}' });
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.temperature).toBe(0);
    expect(body.provider).toEqual({ data_collection: "deny" });
  });

  it("OpenRouter surfaces HTTP errors", async () => {
    const fake = (async () => new Response("rate limited", { status: 429 })) as unknown as typeof fetch;
    await expect(new OpenRouterProvider("k", undefined, fake).complete(req)).rejects.toThrow(/429/);
  });

  it("OpenRouter stops calling once the spend guard's budget is reached", async () => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }], usage: { cost: 0.03 } }));
    }) as unknown as typeof fetch;
    const guard = new SpendGuard(0.05);
    const p = new OpenRouterProvider("k", undefined, fake, 1000, guard);
    await p.complete(req);
    await p.complete(req); // 0.06 spent: over the cap
    await expect(new OpenRouterProvider("k", undefined, fake, 1000, guard).complete(req)).rejects.toThrow(/budget/);
    expect(calls).toBe(2);
    expect(() => selectProvider({ OPENROUTER_API_KEY: "x", LLM_BUDGET_USD: "-1" })).toThrow(/LLM_BUDGET_USD/);
  });

  it("caps spend by default and counts a call without a reported cost at a conservative price", () => {
    const p = selectProvider({ OPENROUTER_API_KEY: "x" }) as OpenRouterProvider;
    expect(p.guard?.limitUsd).toBe(DEFAULT_LLM_BUDGET_USD);
    const g = new SpendGuard(0.01);
    g.add(null, 1000, 1000); // no cost from OpenRouter: priced at $3/M in + $15/M out
    expect(g.spentUsd).toBeCloseTo(0.018);
    expect(() => g.check()).toThrow(/budget/);
  });

  it("selects offline without a key and OpenRouter with one (AC-21)", () => {
    expect(selectProvider({}).name).toBe("offline");
    expect(selectProvider({ OPENROUTER_API_KEY: "x" }).name).toBe("openrouter");
    expect(selectProvider({ OPENROUTER_API_KEY: "x", LLM_PROVIDER: "offline" }).name).toBe("offline");
    expect(() => selectProvider({ LLM_PROVIDER: "openrouter" })).toThrow(/OPENROUTER_API_KEY/);
  });

  it("offline stand-in returns the model output shape with zero cost", async () => {
    const res = await new OfflineProvider().complete({ ...req, context: { ...req.context, message: "I forgot my password, a@b.com" } });
    expect(JSON.parse(res.text)).toMatchObject({ intent: "password_reset", tool: { name: "password_reset", args: { email: "a@b.com" } } });
    expect(res.usd).toBe(0);
  });

  it("offline stand-in classifies with the routing table's keyword hints (L1 AC-17)", async () => {
    const categories = [
      { id: "billing", offlineHints: ["invoice", "vat"] },
      { id: "technical", offlineHints: ["error", "viewer"] },
      { id: "general", offlineHints: [] },
    ];
    const ask = async (text: string) =>
      JSON.parse((await new OfflineProvider().complete({ ...req, context: { task: "l1_classify", message: text, customerTexts: [text], categories, fallback: "general" } })).text);
    expect(await ask("Remove VAT from my invoice")).toMatchObject({ category: "billing" });
    expect(await ask("The viewer shows an error")).toMatchObject({ category: "technical" });
    expect(await ask("I want a person")).toMatchObject({ category: "general" });
  });

  it("offline stand-in classifies the latest message; earlier turns only fill in a bare request for a person", async () => {
    const categories = [
      { id: "orders", offlineHints: ["order", "delivery", "late", "printed"] },
      { id: "technical", offlineHints: ["error", "page", "502"] },
      { id: "general", offlineHints: [] },
    ];
    const ask = async (customerTexts: string[]) =>
      JSON.parse((await new OfflineProvider().complete({ ...req, context: { task: "l1_classify", message: customerTexts.at(-1)!, customerTexts, categories, fallback: "general" } })).text);
    const orderTalk = ["Where is my order?", "My printed order is late, when is the delivery?"];
    // Regression: four order words earlier used to outvote the three error words of the new topic.
    expect(await ask([...orderTalk, "The page shows error 502. Can a person look at it?"])).toMatchObject({ category: "technical" });
    expect(await ask([...orderTalk, "Can I talk to a person?"])).toMatchObject({ category: "orders" });
    expect(await ask(["Hello", "A person please"])).toMatchObject({ category: "general" });
  });
});
