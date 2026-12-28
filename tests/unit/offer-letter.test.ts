import { describe, expect, it } from 'vitest';
import { calculateOffer } from '../../src/core/offer.js';
import { ASSIGNMENT_DISCLOSURE, NOT_A_CONTRACT, OfferLetterError, renderOfferLetter, type LetterParties } from '../../src/core/offer-letter.js';
import { dealAt, deals, validDeal } from '../helpers.js';
import { normalizeDeal } from '../../src/core/deal.js';

describe('offer letter', () => {
  const deal = dealAt('19 Sample Loop');
  const offer = calculateOffer(deal);

  const partyVariants: LetterParties[] = [
    {},
    { sellerName: 'Pat Example' },
    { senderName: 'Sam Sample', senderCompany: 'Sample Homes LLC', senderPhone: '(000) 555-0142' },
    { sellerName: '  ', senderName: '  ' },
  ];

  it.each(partyVariants.map((p) => [JSON.stringify(p), p] as const))('always includes the assignment disclosure (%s)', (_, parties) => {
    const letter = renderOfferLetter(deal, offer, parties);
    expect(letter).toContain(ASSIGNMENT_DISCLOSURE);
    expect(letter).toContain('assign my purchase contract');
    expect(letter).toContain(NOT_A_CONTRACT);
  });

  it('includes the disclosure for every viable sample deal', () => {
    for (const raw of deals) {
      const d = normalizeDeal(raw).deal;
      const o = calculateOffer(d);
      if (o.viable) expect(renderOfferLetter(d, o)).toContain(ASSIGNMENT_DISCLOSURE);
    }
  });

  it('states the suggested offer and the repair allowance', () => {
    const letter = renderOfferLetter(deal, offer);
    expect(letter).toContain('$311,500');
    expect(letter).toContain('$21,000');
    expect(letter).toContain(deal.address);
  });

  it('uses placeholders when parties are missing, and real values when given', () => {
    expect(renderOfferLetter(deal, offer)).toMatch(/\[Seller name\][\s\S]*\[Your phone\][\s\S]*\[Your name\]/);
    const letter = renderOfferLetter(deal, offer, { sellerName: 'Pat Example', senderName: 'Sam Sample', senderCompany: 'Sample Homes LLC' });
    expect(letter).toContain('Dear Pat Example,');
    expect(letter.trimEnd().endsWith('Sam Sample\nSample Homes LLC')).toBe(true);
  });

  it('refuses to write a letter when the numbers do not work', () => {
    const d = validDeal({});
    expect(() => renderOfferLetter(d, calculateOffer(d))).toThrow(OfferLetterError);
  });
});
