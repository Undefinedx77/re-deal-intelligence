// Plain-text offer letter. Every rendering includes the assignment disclosure: the writer is an
// investor who may close with a partner or assign the purchase contract, and the closing buyer
// may pay more. There is no option to leave it out (docs/DECISIONS.md, ADR-003).

import type { Deal } from './deal.js';
import type { Offer } from './offer.js';

export const ASSIGNMENT_DISCLOSURE =
  'Please know that I am a real estate investor, not an owner-occupant. I may close this purchase myself, ' +
  'close it with a partner, or assign my purchase contract to another buyer before closing. If I assign the ' +
  'contract, the buyer who closes may pay more than the price in this letter, and the difference is my fee.';

export const NOT_A_CONTRACT =
  'This letter is not a contract. Nothing is binding until we both sign a written purchase agreement. ' +
  'You are welcome to have an attorney or agent of your choice review any agreement before you sign it.';

export interface LetterParties {
  readonly sellerName?: string;
  readonly senderName?: string;
  readonly senderCompany?: string;
  readonly senderPhone?: string;
}

export class OfferLetterError extends Error {
  override readonly name = 'OfferLetterError';
}

const money = (n: number): string => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

/** Render an offer letter for a viable offer. Placeholders in [brackets] mark details to fill in. */
export function renderOfferLetter(deal: Deal, offer: Offer, parties: LetterParties = {}): string {
  if (!offer.viable || offer.suggested_offer <= 0) {
    throw new OfferLetterError('no letter for a deal whose numbers do not work (offer is not viable)');
  }
  const seller = parties.sellerName?.trim() || '[Seller name]';
  const sender = parties.senderName?.trim() || '[Your name]';
  const company = parties.senderCompany?.trim();
  const phone = parties.senderPhone?.trim() || '[Your phone]';

  return [
    `Dear ${seller},`,
    '',
    `I'm writing about your property at ${deal.address}. I'd like to make a cash offer of ${money(offer.suggested_offer)}, ` +
      'with no financing contingency, and I can work around the closing date that suits you.',
    '',
    `I'm buying the property as-is. My price allows about ${money(offer.repairs)} for repairs, which I will confirm ` +
      'with a walkthrough before we sign anything.',
    '',
    ASSIGNMENT_DISCLOSURE,
    '',
    NOT_A_CONTRACT,
    '',
    `If you'd like to talk it over, call me at ${phone}.`,
    '',
    'Sincerely,',
    sender,
    ...(company ? [company] : []),
    '',
  ].join('\n');
}
