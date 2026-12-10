import type { Order } from "../domain/load.js";
import type { EnvironmentBound } from "./env.js";

export interface OrdersAdapter extends EnvironmentBound {
  /** Returns the order only when it belongs to `customerId` (AC-6). */
  findForCustomer(customerId: string, orderId: string): Order | undefined;
  recentForCustomer(customerId: string, limit: number): Order[];
}

/** Test-environment order system backed by the domain fixtures. */
export class TestEnvOrders implements OrdersAdapter {
  readonly environment = "test" as const;
  readonly name = "orders(test)";
  calls = 0;
  constructor(private orders: Order[]) {}

  findForCustomer(customerId: string, orderId: string): Order | undefined {
    this.calls++;
    const o = this.orders.find((x) => x.id === orderId.trim().toUpperCase());
    return o && o.customerId === customerId ? o : undefined;
  }

  recentForCustomer(customerId: string, limit: number): Order[] {
    this.calls++;
    return this.orders
      .filter((o) => o.customerId === customerId)
      .sort((a, b) => b.placedAt.localeCompare(a.placedAt))
      .slice(0, limit);
  }
}
