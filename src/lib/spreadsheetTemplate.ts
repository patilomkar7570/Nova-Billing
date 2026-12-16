import readXlsxFile from 'read-excel-file/browser';
import type { InvoiceTemplateConfig } from '../../shared/types';

type PaymentFieldConfig = InvoiceTemplateConfig['paymentFields'][number];
type PropertyFieldConfig = InvoiceTemplateConfig['propertyFields'][number];

const BUSINESS_KEY_MAP: Record<string, keyof InvoiceTemplateConfig['business']> = {
  'business name': 'name',
  'company name': 'name',
  'company': 'name',
  'name': 'name',
  'tagline': 'tagline',
  'slogan': 'tagline',
  'subtitle': 'subtitle',
  'description': 'subtitle',
  'address': 'address',
  'business address': 'address',
  'phone': 'phone',
  'mobile': 'phone',
  'contact': 'phone',
  'email': 'email',
  'email address': 'email',
  'rera': 'reraNo',
  'rera no': 'reraNo',
  'rera number': 'reraNo',
  'pan': 'pan',
  'pan no': 'pan',
  'pan number': 'pan',
  'gst': 'gstin',
  'gstin': 'gstin',
  'gst no': 'gstin',
};

const LABEL_KEY_MAP: Record<string, keyof InvoiceTemplateConfig['labels']> = {
  'invoice title': 'invoiceBannerTitle',
  'banner title': 'invoiceBannerTitle',
  'bill to heading': 'billToHeading',
  'bill to': 'billToHeading',
  'invoice details heading': 'invoiceDetailsHeading',
  'property section heading': 'propertySectionHeading',
  'service column': 'colDescriptionLabel',
  'details column': 'colDetailsLabel',
  'amount column': 'colAmountLabel',
  'subtotal label': 'subtotalLabel',
  'discount label': 'discountLabel',
  'other charges label': 'otherChargesLabel',
  'total due label': 'totalDueLabel',
  'amount in words label': 'amountInWordsLabel',
  'payment section heading': 'paymentSectionHeading',
  'for business': 'forBusinessText',
  'signatory': 'signatoryText',
  'authorized signatory': 'signatoryText',
  'footer': 'footerText',
  'footer text': 'footerText',
};

const PAYMENT_KEY_MAP: Record<string, string> = {
  'bank': 'bankName',
  'bank name': 'bankName',
  'account name': 'accountName',
  'account holder': 'accountName',
  'account no': 'accountNo',
  'account number': 'accountNo',
  'ifsc': 'ifscCode',
  'ifsc code': 'ifscCode',
  'branch': 'branch',
  'upi': 'upiId',
  'upi id': 'upiId',
};

function normKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[:._-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function slugKey(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || `field_${Date.now()}`
  );
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let current: string[] = [];
  let cell = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      current.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      current.push(cell.trim());
      rows.push(current);
      current = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      current.push(cell.trim());
      rows.push(current);
      current = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || current.length > 0) {
    current.push(cell.trim());
    rows.push(current);
  }
  return rows;
}

export async function parseSpreadsheetToTemplate(
  file: File,
  baseTemplate: InvoiceTemplateConfig,
): Promise<{ template: InvoiceTemplateConfig; matchedCount: number }> {
  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
  const rows: unknown[][] = isCsv
    ? parseCsvRows(await file.text())
    : (await readXlsxFile(file)).flatMap((sheet) => sheet.data);

  const next = structuredClone(baseTemplate);
  let sectionHint: 'auto' | 'business' | 'labels' | 'payment' | 'property' | 'styles' = 'auto';
  let matchedCount = 0;

  const customPaymentFields: PaymentFieldConfig[] = [];
  const customPropertyFields: PropertyFieldConfig[] = [];

  for (const row of rows) {
    const cells = row.map((c) => String(c ?? '').trim());
    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length === 0) continue;

    let rawSection = '';
    let rawKey = '';
    let rawVal = '';

    if (nonEmpty.length === 1) {
      const header = normKey(nonEmpty[0]);
      if (header.includes('business') || header.includes('company')) sectionHint = 'business';
      else if (header.includes('payment') || header.includes('bank')) sectionHint = 'payment';
      else if (header.includes('property') || header.includes('transaction')) sectionHint = 'property';
      else if (header.includes('label') || header.includes('heading')) sectionHint = 'labels';
      else if (header.includes('style') || header.includes('color')) sectionHint = 'styles';
      continue;
    }

    if (cells.length >= 3 && cells[0] && cells[1]) {
      const maybeSec = normKey(cells[0]);
      if (['section', 'group', 'category'].includes(maybeSec)) continue;
      if (['business', 'company', 'header'].some((s) => maybeSec.includes(s))) rawSection = 'business';
      else if (['payment', 'bank'].some((s) => maybeSec.includes(s))) rawSection = 'payment';
      else if (['property', 'transaction', 'custom'].some((s) => maybeSec.includes(s))) rawSection = 'property';
      else if (['label', 'heading'].some((s) => maybeSec.includes(s))) rawSection = 'labels';
      else if (['style', 'color', 'theme'].some((s) => maybeSec.includes(s))) rawSection = 'styles';

      if (rawSection) {
        rawKey = cells[1];
        rawVal = cells[2];
      } else {
        rawKey = nonEmpty[0];
        rawVal = nonEmpty.slice(1).join(' ');
      }
    } else {
      rawKey = nonEmpty[0];
      rawVal = nonEmpty.slice(1).join(' ');
    }

    const key = normKey(rawKey);
    if (
      ['field', 'key', 'attribute', 'label', 'item'].includes(key) &&
      ['value', 'default', 'default value', 'text'].includes(normKey(rawVal))
    ) {
      continue;
    }

    const activeSec = rawSection || sectionHint;

    if (key === 'primary color' && /^#[0-9a-f]{6}$/i.test(rawVal)) {
      next.styles.primaryColor = rawVal;
      matchedCount += 1;
      continue;
    }
    if (key === 'accent color' && /^#[0-9a-f]{6}$/i.test(rawVal)) {
      next.styles.accentColor = rawVal;
      matchedCount += 1;
      continue;
    }
    if (key === 'invoice prefix' || key === 'invoice number prefix') {
      next.invoiceNumberPrefix = rawVal;
      matchedCount += 1;
      continue;
    }
    if (key === 'payment terms' || key === 'default payment terms') {
      next.defaultPaymentTerms = rawVal;
      matchedCount += 1;
      continue;
    }

    const bizProp = BUSINESS_KEY_MAP[key];
    if (bizProp && (activeSec === 'auto' || activeSec === 'business')) {
      (next.business[bizProp] as string) = rawVal;
      if (bizProp === 'name') {
        next.labels.forBusinessText = `For ${rawVal}`;
      }
      matchedCount += 1;
      continue;
    }

    const payKey = PAYMENT_KEY_MAP[key];
    if (payKey && (activeSec === 'auto' || activeSec === 'payment')) {
      const existing = next.paymentFields.find((f) => f.key === payKey);
      if (existing) {
        existing.defaultValue = rawVal;
      } else {
        customPaymentFields.push({
          id: `pay-${slugKey(rawKey)}`,
          key: payKey,
          label: `${rawKey.replace(/:+$/, '')}:`,
          defaultValue: rawVal,
          visible: true,
        });
      }
      matchedCount += 1;
      continue;
    }

    const lblProp = LABEL_KEY_MAP[key];
    if (lblProp && (activeSec === 'auto' || activeSec === 'labels')) {
      next.labels[lblProp] = rawVal;
      matchedCount += 1;
      continue;
    }

    if (activeSec === 'payment') {
      const k = slugKey(rawKey);
      const existing = next.paymentFields.find((f) => f.key === k);
      if (existing) {
        existing.defaultValue = rawVal;
      } else {
        customPaymentFields.push({
          id: `pay-${k}`,
          key: k,
          label: `${rawKey.replace(/:+$/, '')}:`,
          defaultValue: rawVal,
          visible: true,
        });
      }
      matchedCount += 1;
      continue;
    }

    if (activeSec === 'property') {
      const k = slugKey(rawKey);
      const existing = next.propertyFields.find((f) => f.key === k || normKey(f.label) === key);
      if (existing) {
        existing.placeholder = rawVal;
      } else {
        customPropertyFields.push({
          id: `pf-${k}`,
          key: k,
          label: `${rawKey.replace(/:+$/, '')}:`,
          visible: true,
          column: customPropertyFields.length % 2 === 0 ? 'left' : 'right',
          placeholder: rawVal,
        });
      }
      matchedCount += 1;
    }
  }

  if (customPaymentFields.length > 0) {
    next.paymentFields = [...next.paymentFields, ...customPaymentFields];
  }
  if (customPropertyFields.length > 0) {
    next.propertyFields = [...next.propertyFields, ...customPropertyFields];
  }

  return { template: next, matchedCount };
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportTemplateToSpreadsheet(template: InvoiceTemplateConfig): void {
  const rows: [string, string, string][] = [
    ['Section', 'Field', 'Value'],
    ['Business', 'Business Name', template.business.name],
    ['Business', 'Tagline', template.business.tagline],
    ['Business', 'Subtitle', template.business.subtitle],
    ['Business', 'Address', template.business.address],
    ['Business', 'Phone', template.business.phone],
    ['Business', 'Email', template.business.email],
    ['Business', 'RERA No', template.business.reraNo],
    ['Business', 'PAN', template.business.pan],
    ['Business', 'GSTIN', template.business.gstin],
    ['Business', 'Invoice Prefix', template.invoiceNumberPrefix],
    ['Business', 'Payment Terms', template.defaultPaymentTerms],
    ['Styles', 'Primary Color', template.styles.primaryColor],
    ['Styles', 'Accent Color', template.styles.accentColor],
    ['Labels', 'Invoice Title', template.labels.invoiceBannerTitle],
    ['Labels', 'For Business', template.labels.forBusinessText],
    ['Labels', 'Authorized Signatory', template.labels.signatoryText],
    ['Labels', 'Footer Text', template.labels.footerText],
    ...template.paymentFields.map((pf): [string, string, string] => [
      'Payment',
      pf.label.replace(/:+$/, ''),
      pf.defaultValue,
    ]),
    ...template.propertyFields.map((pf): [string, string, string] => [
      'Property',
      pf.label.replace(/:+$/, ''),
      pf.placeholder || '',
    ]),
  ];

  const csv = `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'NovaBilling_Invoice_Template.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
