import type { InvoiceLineItem, InvoiceTotals } from './types';
import { numberToIndianRupeeWords } from './indianCurrency';

/**
 * Parses a numeric string that may contain commas, currency symbols, or spaces.
 * Rejects invalid characters, NaN, and Infinity.
 */
export function parseNumericValue(raw: string): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const cleaned = raw.replace(/[₹,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses a percentage string like "2%" or "1.5 %" into a finite non-negative number.
 * Clamps or rejects invalid percentages (negative, NaN, Infinity).
 */
export function parsePercentageRate(raw: string): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const match = raw.trim().match(/^(\d+(?:\.\d+)?)\s*%$/);
  if (!match) return null;
  const pct = Number(match[1]);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100000) return null;
  return pct;
}

/**
 * Finds the consideration value from line items (if present) and computes brokerage
 * when a brokerage row has a percentage rate like "2%".
 */
export function recalculateBrokerageLineItems(
  items: InvoiceLineItem[],
  fallbackPropertyValue?: string,
): InvoiceLineItem[] {
  if (!Array.isArray(items)) return [];
  let baseValue: number | null = null;

  for (const item of items) {
    const desc = (item.description || '').toLowerCase();
    if (desc.includes('consideration') || desc.includes('property value')) {
      const parsed = parseNumericValue(item.detailsRate || '');
      if (parsed !== null && parsed > 0) {
        baseValue = parsed;
        break;
      }
      if (typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0) {
        baseValue = item.amount;
        break;
      }
    }
  }

  if (baseValue === null && fallbackPropertyValue) {
    const parsedProp = parseNumericValue(fallbackPropertyValue);
    if (parsedProp !== null && parsedProp > 0) {
      baseValue = parsedProp;
    }
  }

  if (baseValue === null) return items;

  return items.map((item) => {
    const desc = (item.description || '').toLowerCase();
    const isBrokerageRow = desc.includes('brokrage') || desc.includes('brokerage') || desc.includes('commission');
    const pct = parsePercentageRate(item.detailsRate || '');
    if (isBrokerageRow && pct !== null) {
      const calculated = Math.round(((baseValue as number) * pct) / 100);
      return {
        ...item,
        amount: Number.isFinite(calculated) ? calculated : 0,
      };
    }
    return item;
  });
}

export function computeInvoiceTotals(
  lineItems: InvoiceLineItem[],
  discount = 0,
  otherCharges = 0,
): InvoiceTotals {
  const safeItems = Array.isArray(lineItems) ? lineItems : [];
  const subtotal = safeItems.reduce((sum, item) => {
    const val = typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0 ? item.amount : 0;
    return sum + val;
  }, 0);

  const safeDiscount = typeof discount === 'number' && Number.isFinite(discount) && discount > 0 ? discount : 0;
  const safeOther = typeof otherCharges === 'number' && Number.isFinite(otherCharges) && otherCharges > 0 ? otherCharges : 0;
  const totalDue = Math.max(0, Math.round((subtotal + safeOther - safeDiscount) * 100) / 100);

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    discount: Math.round(safeDiscount * 100) / 100,
    otherCharges: Math.round(safeOther * 100) / 100,
    totalDue,
    amountInWords: numberToIndianRupeeWords(totalDue),
  };
}

/**
 * Generates the next sequential invoice number in format PREFIX-YYYY-NNN (e.g. INV-2026-216).
 */
export function generateNextInvoiceNumber(
  existingNumbers: string[],
  prefix = 'INV-',
  year = new Date().getFullYear(),
): string {
  const safePrefix = (prefix || 'INV-').trim() || 'INV-';
  const cleanPrefix = safePrefix.endsWith('-') ? safePrefix : `${safePrefix}-`;
  const yearPrefix = `${cleanPrefix}${year}-`;
  let maxSeq = 0;

  for (const num of existingNumbers) {
    if (typeof num !== 'string') continue;
    const match = num.match(/(\d+)$/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  const nextSeq = maxSeq > 0 ? maxSeq + 1 : 1;
  return `${yearPrefix}${String(nextSeq).padStart(3, '0')}`;
}

export interface OfflineNumberAllocation {
  invoiceNumber: string;
  isLocalDraft: boolean;
  nextReservedSeq?: number | null;
}

/**
 * Allocates a collision-free invoice number offline:
 * 1) Uses the device's PC-reserved range if available.
 * 2) Falls back to a device-scoped local draft identifier (DRAFT-<DEV>-NNN)
 *    which is upgraded to an official sequential number upon sync.
 */
export function allocateOfflineInvoiceNumber(
  existingNumbers: string[],
  prefix = 'INV-',
  deviceId = 'local',
  reservedRange?: { start?: number | null; end?: number | null; nextSeq?: number | null },
  year = new Date().getFullYear(),
): OfflineNumberAllocation {
  const safePrefix = (prefix || 'INV-').trim() || 'INV-';
  const cleanPrefix = safePrefix.endsWith('-') ? safePrefix : `${safePrefix}-`;

  if (
    reservedRange?.start != null &&
    reservedRange?.end != null &&
    reservedRange.start <= reservedRange.end
  ) {
    let seq = reservedRange.nextSeq ?? reservedRange.start;
    const existingSet = new Set(existingNumbers.map((n) => n.toUpperCase()));
    while (seq <= reservedRange.end) {
      const candidate = `${cleanPrefix}${year}-${String(seq).padStart(3, '0')}`;
      if (!existingSet.has(candidate.toUpperCase())) {
        return {
          invoiceNumber: candidate,
          isLocalDraft: false,
          nextReservedSeq: seq + 1,
        };
      }
      seq += 1;
    }
  }

  const shortDev = deviceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'MOBL';
  const draftPrefix = `DRAFT-${shortDev}-`;
  let maxDraft = 0;
  for (const num of existingNumbers) {
    if (typeof num === 'string' && num.toUpperCase().startsWith(draftPrefix)) {
      const m = num.match(/(\d+)$/);
      if (m) {
        const parsed = parseInt(m[1], 10);
        if (Number.isFinite(parsed) && parsed > maxDraft) maxDraft = parsed;
      }
    }
  }
  return {
    invoiceNumber: `${draftPrefix}${String(maxDraft + 1).padStart(3, '0')}`,
    isLocalDraft: true,
    nextReservedSeq: reservedRange?.nextSeq ?? null,
  };
}
