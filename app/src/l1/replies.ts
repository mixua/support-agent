/** Customer-facing handover text: a template over the ticket, never model text (AC-11, AC-15). */
export const handoverReply = (o: { ticketId: string; team: string; hours: string; customerAsked: boolean }) =>
  `${o.customerAsked ? "Of course — I'm connecting you with a person." : "I couldn't resolve this myself, so I'm handing it to a person."} ` +
  `Your reference is ${o.ticketId}. I've passed it to our ${o.team} together with our conversation and the steps I already tried, so you won't need to repeat yourself. ` +
  `They are available ${o.hours}.`;
