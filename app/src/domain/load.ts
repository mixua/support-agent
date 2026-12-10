import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const KbArticle = z.object({
  id: z.string().regex(/^kb-\d{3}$/),
  title: z.string().min(1),
  tags: z.array(z.string()),
  body: z.string().min(1),
});
export type KbArticle = z.infer<typeof KbArticle>;

export const Customer = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  plan: z.string(),
  company: z.string().optional(),
});
export type Customer = z.infer<typeof Customer>;

export const OrderStatus = z.enum(["processing", "printing", "shipped", "delivered", "on_hold"]);
export const Order = z.object({
  id: z.string().regex(/^ORD-\d{4}$/),
  customerId: z.string(),
  placedAt: z.string(),
  updatedAt: z.string(),
  status: OrderStatus,
  carrier: z.string().optional(),
  trackingNumber: z.string().optional(),
  holdReason: z.string().optional(),
  items: z.array(z.object({ sku: z.string(), title: z.string(), format: z.string(), qty: z.number() })).min(1),
  total: z.number(),
});
export type Order = z.infer<typeof Order>;

export const DomainInfo = z.object({
  name: z.string(),
  description: z.string(),
  supportHours: z.string(),
  /** "Today" of the synthetic records (ISO date). L2 measures its 90-day order window from it when no
   *  clock is injected, so the demo and eval do not age out as wall time moves on. */
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional(),
});

/** L1 routing table (SPEC-2026-12-10-l1-routing-handoff): category → queue. Trusted fixture data. */
export const RoutingCategory = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]*$/),
  label: z.string().min(1),
  /** Sent to the classification model as trusted data. */
  description: z.string().min(1),
  queue: z.string().min(1),
  queueLabel: z.string().min(1),
  /** Keyword hints for the offline stand-in model only. */
  offlineHints: z.array(z.string()).default([]),
});
export type RoutingCategory = z.infer<typeof RoutingCategory>;

/** L2 specialist team (SPEC-2026-12-10-l2-specialist-context): its queue and the categories it owns. */
export const SpecialistConfig = z.object({
  queue: z.string().min(1),
  queueLabel: z.string().min(1),
  categories: z.array(z.string()).min(1),
});
export type SpecialistConfig = z.infer<typeof SpecialistConfig>;

export const RoutingTable = z
  .object({ fallback: z.string(), categories: z.array(RoutingCategory).min(1), specialist: SpecialistConfig.optional() })
  .superRefine((t, ctx) => {
    const ids = t.categories.map((c) => c.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "duplicate category id" });
    if (!ids.includes(t.fallback)) ctx.addIssue({ code: "custom", message: `fallback "${t.fallback}" is not a category` });
    for (const c of t.specialist?.categories ?? [])
      if (!ids.includes(c)) ctx.addIssue({ code: "custom", message: `specialist category "${c}" is not a category` });
  });
export type RoutingTable = z.infer<typeof RoutingTable>;

/** Back-office records the L2 investigation reads (test environment only). Optional fixture. */
export const Payment = z.object({
  id: z.string(),
  orderId: z.string(),
  customerId: z.string(),
  amount: z.number(),
  currency: z.string(),
  status: z.enum(["captured", "refunded", "failed", "pending"]),
  at: z.string(),
  /** Only what the ledger stores, e.g. "card ending 4242". */
  method: z.string(),
});
export type Payment = z.infer<typeof Payment>;
export const Licence = z.object({
  id: z.string(),
  orderId: z.string(),
  customerId: z.string(),
  sku: z.string(),
  status: z.enum(["active", "revoked", "expired"]),
  issuedAt: z.string(),
  downloadsUsed: z.number().int(),
  downloadsAllowed: z.number().int(),
});
export type Licence = z.infer<typeof Licence>;
export const SystemEvent = z.object({
  id: z.string(),
  at: z.string(),
  system: z.string(),
  orderId: z.string().nullable(),
  customerId: z.string(),
  code: z.string(),
  message: z.string(),
});
export type SystemEvent = z.infer<typeof SystemEvent>;
export const Records = z.object({
  payments: z.array(Payment).default([]),
  licences: z.array(Licence).default([]),
  events: z.array(SystemEvent).default([]),
});
export type Records = z.infer<typeof Records>;

export interface Domain {
  folder: string;
  info: z.infer<typeof DomainInfo>;
  kb: KbArticle[];
  customers: Customer[];
  orders: Order[];
  routing: RoutingTable;
  records: Records;
}

const here = dirname(fileURLToPath(import.meta.url));
export const FIXTURES_ROOT = resolve(here, "../../fixtures");
export const DEFAULT_DOMAIN = "standards-portal";

/** Parses `---\nkey: value\ntags: [a, b]\n---\nbody`. Only the keys the KB uses. */
export function parseArticle(raw: string, file: string): KbArticle {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw.replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`KB article ${file}: missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const kv = /^(\w+):\s*(.*)$/.exec(line.trim());
    if (kv) meta[kv[1]!] = kv[2]!;
  }
  const tags = (meta.tags ?? "")
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const parsed = KbArticle.safeParse({ id: meta.id, title: meta.title, tags, body: m[2]!.trim() });
  if (!parsed.success) throw new Error(`KB article ${file}: ${parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
  return parsed.data;
}

function readJson<T>(path: string, schema: z.ZodType<T>): T {
  if (!existsSync(path)) throw new Error(`Domain fixture missing: ${path}`);
  return schema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** Loads a domain fixture folder. `name` is a folder under fixtures/ or an absolute path. */
export function loadDomain(name: string = process.env.DOMAIN ?? DEFAULT_DOMAIN): Domain {
  const folder = name.startsWith("/") ? name : join(FIXTURES_ROOT, name);
  const kbDir = join(folder, "kb");
  if (!existsSync(kbDir)) throw new Error(`Domain fixture missing: ${kbDir}`);
  const kb = readdirSync(kbDir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => parseArticle(readFileSync(join(kbDir, f), "utf8"), f));
  if (kb.length === 0) throw new Error(`Domain fixture has no KB articles: ${kbDir}`);
  const ids = new Set<string>();
  for (const a of kb) {
    if (ids.has(a.id)) throw new Error(`Duplicate KB article id: ${a.id}`);
    ids.add(a.id);
  }
  const info = readJson(join(folder, "domain.json"), DomainInfo);
  const customers = readJson(join(folder, "customers.json"), z.array(Customer));
  const orders = readJson(join(folder, "orders.json"), z.array(Order));
  const routing = readJson(join(folder, "routing.json"), RoutingTable);
  const recordsPath = join(folder, "records.json");
  const records = existsSync(recordsPath) ? readJson(recordsPath, Records) : Records.parse({});
  const custIds = new Set(customers.map((c) => c.id));
  for (const o of orders) {
    if (!custIds.has(o.customerId)) throw new Error(`Order ${o.id} references unknown customer ${o.customerId}`);
  }
  const orderOwner = new Map(orders.map((o) => [o.id, o.customerId]));
  for (const r of [...records.payments, ...records.licences, ...records.events]) {
    if (!custIds.has(r.customerId)) throw new Error(`Record ${r.id} references unknown customer ${r.customerId}`);
    if (r.orderId && orderOwner.get(r.orderId) !== r.customerId) throw new Error(`Record ${r.id}: order ${r.orderId} does not belong to ${r.customerId}`);
  }
  return { folder, info, kb, customers, orders, routing, records };
}
