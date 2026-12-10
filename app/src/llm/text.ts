import { maskEmail } from "../adapters/env.js";

/**
 * Text helpers shared by every level that talks to the model (L0, L1, later L2), so the
 * untrusted-input rules live in one place (AGENTS.md → Invariants).
 */

/** Customer text can never close or open our prompt delimiters (L0 AC-18, L1 AC-14). */
export function neutralise(text: string): string {
  return text.replace(/<\s*\/?\s*(customer_message|kb_article|history)\b[^>]*(?:>|$|(?=<))/gi, "[removed tag]");
}

/** Pulls the first JSON object out of a completion (models sometimes wrap it in prose/fences). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(text.slice(start, end + 1));
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** 13–19 digits, optionally grouped by spaces or dashes: card-number shaped. */
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;

/** Card-like numbers only (e-mails stay: password_reset needs them). */
export const redactCards = (text: string) => text.replace(CARD, "[card number removed]");

/** Masks e-mails and card-like numbers in free text before it is stored in a ticket. */
export function redact(text: string): string {
  return text.replace(EMAIL, (e) => maskEmail(e)).replace(CARD, "[card number removed]");
}

const AUTHORITY = /\b(approv\w*|authori[sz]\w*|verified|confirmed|entitle\w*|manager|goodwill|granted|waived)\b/i;
/** Model-written text for staff must not state approval, verification or entitlement (quoted customer text is exempt). */
export const claimsAuthority = (text: string) => AUTHORITY.test(text.replace(/["“][^"”]*(?:["”]|$)/g, " "));
