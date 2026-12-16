const ONES = [
  '',
  'ONE',
  'TWO',
  'THREE',
  'FOUR',
  'FIVE',
  'SIX',
  'SEVEN',
  'EIGHT',
  'NINE',
  'TEN',
  'ELEVEN',
  'TWELVE',
  'THIRTEEN',
  'FOURTEEN',
  'FIFTEEN',
  'SIXTEEN',
  'SEVENTEEN',
  'EIGHTEEN',
  'NINETEEN',
];

const TENS = [
  '',
  '',
  'TWENTY',
  'THIRTY',
  'FORTY',
  'FIFTY',
  'SIXTY',
  'SEVENTY',
  'EIGHTY',
  'NINETY',
];

function twoDigitsToWords(n: number): string {
  const safe = Math.max(0, Math.min(99, Math.floor(n)));
  if (safe < 20) return ONES[safe];
  const ten = Math.floor(safe / 10);
  const unit = safe % 10;
  return unit > 0 ? `${TENS[ten]} ${ONES[unit]}` : TENS[ten];
}

function threeDigitsToWords(n: number): string {
  const safe = Math.max(0, Math.min(999, Math.floor(n)));
  if (safe === 0) return '';
  const hundred = Math.floor(safe / 100);
  const rem = safe % 100;
  if (hundred > 0 && rem > 0) {
    return `${ONES[hundred]} HUNDRED ${twoDigitsToWords(rem)}`;
  }
  if (hundred > 0) {
    return `${ONES[hundred]} HUNDRED`;
  }
  return twoDigitsToWords(rem);
}

function integerToIndianWords(num: number, depth = 0): string {
  if (!Number.isFinite(num) || num <= 0) return 'ZERO';
  if (depth > 4) return num.toLocaleString('en-IN');

  const parts: string[] = [];
  const crores = Math.floor(num / 10000000);
  let rem = num % 10000000;
  const lakhs = Math.floor(rem / 100000);
  rem %= 100000;
  const thousands = Math.floor(rem / 1000);
  rem %= 1000;

  if (crores > 0) {
    parts.push(`${integerToIndianWords(crores, depth + 1)} CRORE`);
  }
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} LAKH`);
  }
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} THOUSAND`);
  }
  if (rem > 0) {
    parts.push(threeDigitsToWords(rem));
  }

  return parts.join(' ').trim();
}

/**
 * Converts a numeric INR amount into Indian Rupee words, e.g.:
 * 57461 -> "FIFTY SEVEN THOUSAND FOUR HUNDRED SIXTY ONE RUPEES ONLY"
 */
export function numberToIndianRupeeWords(amount: number): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return 'ZERO RUPEES ONLY';
  }
  if (amount > 1e15) {
    return 'AMOUNT EXCEEDS WORD CONVERSION LIMIT';
  }

  const rounded = Math.round(amount * 100) / 100;
  const rupees = Math.floor(rounded);
  let paise = Math.round((rounded - rupees) * 100);
  if (paise >= 100) {
    paise = 0;
  }

  const rupeeWords = rupees > 0 ? `${integerToIndianWords(rupees)} RUPEES` : '';
  const paiseWords = paise > 0 ? `${twoDigitsToWords(paise)} PAISE` : '';

  if (rupeeWords && paiseWords) {
    return `${rupeeWords} AND ${paiseWords} ONLY`;
  }
  if (rupeeWords) {
    return `${rupeeWords} ONLY`;
  }
  if (paiseWords) {
    return `${paiseWords} ONLY`;
  }
  return 'ZERO RUPEES ONLY';
}

/**
 * Formats a number using the Indian numbering system (en-IN) with 2 decimals when requested.
 */
export function formatINR(value: number, decimals = 2): string {
  const safe = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
