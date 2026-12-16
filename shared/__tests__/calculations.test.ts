import { describe, expect, it } from 'vitest';
import { numberToIndianRupeeWords, formatINR } from '../indianCurrency';
import {
  allocateOfflineInvoiceNumber,
  computeInvoiceTotals,
  generateNextInvoiceNumber,
  parseNumericValue,
  parsePercentageRate,
  recalculateBrokerageLineItems,
} from '../calculations';

describe('Indian Rupee Words Conversion', () => {
  it('converts 57461 to FIFTY SEVEN THOUSAND FOUR HUNDRED SIXTY ONE RUPEES ONLY', () => {
    expect(numberToIndianRupeeWords(57461)).toBe(
      'FIFTY SEVEN THOUSAND FOUR HUNDRED SIXTY ONE RUPEES ONLY',
    );
  });

  it('handles lakhs and crores correctly', () => {
    expect(numberToIndianRupeeWords(125000)).toBe('ONE LAKH TWENTY FIVE THOUSAND RUPEES ONLY');
    expect(numberToIndianRupeeWords(10500000)).toBe('ONE CRORE FIVE LAKH RUPEES ONLY');
  });

  it('handles paise, zero, negative, NaN, and Infinity safely', () => {
    expect(numberToIndianRupeeWords(0)).toBe('ZERO RUPEES ONLY');
    expect(numberToIndianRupeeWords(-500)).toBe('ZERO RUPEES ONLY');
    expect(numberToIndianRupeeWords(Number.NaN)).toBe('ZERO RUPEES ONLY');
    expect(numberToIndianRupeeWords(Number.POSITIVE_INFINITY)).toBe('ZERO RUPEES ONLY');
    expect(numberToIndianRupeeWords(150.5)).toBe('ONE HUNDRED FIFTY RUPEES AND FIFTY PAISE ONLY');
  });

  it('handles extraordinary values (hundreds of crores & limit guard)', () => {
    expect(numberToIndianRupeeWords(9999999999)).toBe(
      'NINE HUNDRED NINETY NINE CRORE NINETY NINE LAKH NINETY NINE THOUSAND NINE HUNDRED NINETY NINE RUPEES ONLY',
    );
    expect(numberToIndianRupeeWords(1e16)).toBe('AMOUNT EXCEEDS WORD CONVERSION LIMIT');
  });

  it('formats INR with Indian grouping and handles NaN/Infinity', () => {
    expect(formatINR(3361347, 0)).toBe('33,61,347');
    expect(formatINR(57461, 2)).toBe('57,461.00');
    expect(formatINR(Number.NaN, 2)).toBe('0.00');
  });
});

describe('Invalid Characters & Extraordinary Percentages', () => {
  it('rejects invalid numeric strings and accepts formatted INR', () => {
    expect(parseNumericValue('₹28,73,077')).toBe(2873077);
    expect(parseNumericValue('abc123')).toBeNull();
    expect(parseNumericValue('<script>alert(1)</script>')).toBeNull();
    expect(parseNumericValue('12.34.56')).toBeNull();
    expect(parseNumericValue('!@#$%^&*()')).toBeNull();
  });

  it('handles valid and invalid/extraordinary percentage strings safely', () => {
    expect(parsePercentageRate('2%')).toBe(2);
    expect(parsePercentageRate('0.25 %')).toBe(0.25);
    expect(parsePercentageRate('0%')).toBe(0);
    expect(parsePercentageRate('150%')).toBe(150);
    expect(parsePercentageRate('-5%')).toBeNull();
    expect(parsePercentageRate('abc%')).toBeNull();
    expect(parsePercentageRate('2.5%%')).toBeNull();
    expect(parsePercentageRate('999999%')).toBeNull();
  });

  it('auto-calculates brokerage from consideration value and handles extraordinary values', () => {
    const items = [
      { id: '1', description: 'Consideration value', detailsRate: '2,873,077', amount: null },
      { id: '2', description: 'Brokerage value', detailsRate: '2%', amount: null },
    ];
    const recalc = recalculateBrokerageLineItems(items);
    expect(recalc[1].amount).toBe(57462);

    const invalidItems = [
      { id: '1', description: 'Consideration value', detailsRate: 'INVALID_TEXT_@#$', amount: null },
      { id: '2', description: 'Brokerage value', detailsRate: 'abc%', amount: 100 },
    ];
    const recalcInvalid = recalculateBrokerageLineItems(invalidItems);
    expect(recalcInvalid[1].amount).toBe(100);
  });
});

describe('Invoice Totals, Multi-Item Stress & Numbering', () => {
  it('computes subtotal, discount, other charges, totalDue, and words', () => {
    const totals = computeInvoiceTotals(
      [
        { id: '1', description: 'Brokerage', detailsRate: '2%', amount: 57461 },
        { id: '2', description: 'Documentation', detailsRate: '', amount: 2539 },
      ],
      1000,
      500,
    );
    expect(totals.subtotal).toBe(60000);
    expect(totals.discount).toBe(1000);
    expect(totals.otherCharges).toBe(500);
    expect(totals.totalDue).toBe(59500);
    expect(totals.amountInWords).toBe('FIFTY NINE THOUSAND FIVE HUNDRED RUPEES ONLY');
  });

  it('never produces negative totalDue even if discount > subtotal or NaN', () => {
    const totals = computeInvoiceTotals(
      [{ id: '1', description: 'Fee', detailsRate: '', amount: 1000 }],
      5000,
      Number.NaN,
    );
    expect(totals.totalDue).toBe(0);
    expect(totals.amountInWords).toBe('ZERO RUPEES ONLY');
  });

  it('handles 60 line items cleanly without precision drift', () => {
    const manyItems = Array.from({ length: 60 }, (_, i) => ({
      id: `li-${i}`,
      description: `Service #${i + 1}`,
      detailsRate: '',
      amount: 1000.25,
    }));
    const totals = computeInvoiceTotals(manyItems, 0, 0);
    expect(totals.subtotal).toBe(60015);
    expect(totals.totalDue).toBe(60015);
  });

  it('generates next sequential invoice number without collisions', () => {
    const next = generateNextInvoiceNumber(['INV-2026-215', 'INV-2026-216'], 'INV-', 2026);
    expect(next).toBe('INV-2026-217');
  });

  it('allocates offline numbers from PC-reserved range and falls back to device draft IDs', () => {
    const reserved = allocateOfflineInvoiceNumber(['INV-2026-300'], 'INV-', 'dev-abc123', {
      start: 300,
      end: 399,
      nextSeq: 300,
    }, 2026);
    expect(reserved.invoiceNumber).toBe('INV-2026-301');
    expect(reserved.isLocalDraft).toBe(false);
    expect(reserved.nextReservedSeq).toBe(302);

    const fallback = allocateOfflineInvoiceNumber(['DRAFT-DEVA-001'], 'INV-', 'dev-abc123', {
      start: 300,
      end: 300,
      nextSeq: 301,
    }, 2026);
    expect(fallback.invoiceNumber).toBe('DRAFT-DEVA-002');
    expect(fallback.isLocalDraft).toBe(true);
  });
});
