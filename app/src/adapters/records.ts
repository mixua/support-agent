import type { Licence, Order, Payment, Records, SystemEvent } from "../domain/load.js";
import type { AuditLog } from "./audit.js";
import type { EnvironmentBound } from "./env.js";

/** What the L2 investigation sees for one customer: only that customer's records (L2 AC-5). */
export interface CustomerRecords {
  orders: Order[];
  payments: Payment[];
  licences: Licence[];
  events: SystemEvent[];
}

export interface RecordsAdapter extends EnvironmentBound {
  /** Read-only. Every row returned belongs to `customerId`; `orderIds` narrows to those orders. */
  forCustomer(customerId: string, orderIds: string[]): CustomerRecords;
}

/** Test-environment payments ledger, licence service and system log over fixtures. Every lookup is audited (L2 AC-15). */
export class TestEnvRecords implements RecordsAdapter {
  readonly environment = "test" as const;
  readonly name = "records(test)";
  calls = 0;
  constructor(private orders: Order[], private records: Records, private audit: AuditLog) {}

  forCustomer(customerId: string, orderIds: string[]): CustomerRecords {
    this.calls++;
    const ids = new Set(orderIds);
    const mine = <T extends { customerId: string; orderId: string | null }>(xs: T[]) =>
      xs.filter((x) => x.customerId === customerId && x.orderId !== null && ids.has(x.orderId));
    const out: CustomerRecords = {
      orders: this.orders.filter((o) => o.customerId === customerId && ids.has(o.id)),
      payments: mine(this.records.payments),
      licences: mine(this.records.licences),
      events: mine(this.records.events),
    };
    this.audit.record({
      tool: "records_lookup",
      args: { orders: [...ids].join(",") },
      outcome: `${out.payments.length} payments, ${out.licences.length} licences, ${out.events.length} events`,
      customerId,
    });
    return out;
  }
}
