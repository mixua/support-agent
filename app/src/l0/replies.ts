import type { Order } from "../domain/load.js";

/** Tool replies are templates over records, never model text (AC-5). */
export function orderLine(o: Order): string {
  const what = o.items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.title}` : i.title)).join(", ");
  const head = `Order ${o.id} (${what})`;
  switch (o.status) {
    case "processing":
      return `${head} is being processed (last update ${o.updatedAt}).`;
    case "printing":
      return `${head} is being printed; printing takes 1–2 business days (last update ${o.updatedAt}).`;
    case "shipped":
      return `${head} has shipped with ${o.carrier ?? "the carrier"}, tracking number ${o.trackingNumber ?? "pending"} (last update ${o.updatedAt}).`;
    case "delivered":
      return o.items.every((i) => i.format === "pdf")
        ? `${head} is complete; the PDF is in My Library (since ${o.updatedAt}).`
        : `${head} was delivered${o.carrier ? ` by ${o.carrier}` : ""} on ${o.updatedAt}.`;
    case "on_hold":
      return `${head} is on hold: ${o.holdReason ?? "we need more information from you"} (since ${o.updatedAt}).`;
  }
}

export const REPLIES = {
  empty: "Could you tell me what you need help with?",
  signIn: "Please sign in to your account so I can look up your orders. If you cannot sign in, I can help you reset your password.",
  orderNotFound: (id: string) => `I couldn't find an order ${id.toUpperCase()} on your account. Please check the number in your order confirmation e-mail.`,
  noOrders: "I don't see any orders on your account yet.",
  askEmail: "Which e-mail address is your account registered with? I'll send a reset link there.",
  resetConfirm:
    "If an account exists for that e-mail address, a password reset link has been sent to it. The link is valid for 60 minutes. If you requested one in the last 10 minutes, please use that link.",
  handoff: (hours: string) =>
    `I'm passing your request to our support team together with our conversation, so you won't need to repeat yourself. They are available ${hours}.`,
} as const;
