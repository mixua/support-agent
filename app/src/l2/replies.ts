/** Customer-facing text on escalation: a template, never model text (AC-11, AC-12). */
export const specialistReply = (o: { ticketId: string; team: string; hours: string; customerAsked: boolean }) =>
  `${o.customerAsked ? "Of course — I'm connecting you with a person." : "I couldn't resolve this myself, so I'm handing it to a person."} ` +
  `Your reference is ${o.ticketId}. I've already checked your order, payment and download records, and this needs a closer look, ` +
  `so I've passed it straight to our ${o.team} with everything I found. You won't need to repeat yourself or send anything else. ` +
  `They are available ${o.hours}.`;
