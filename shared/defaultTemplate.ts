import type { InvoiceRecord, InvoiceTemplateConfig } from './types';
import { computeInvoiceTotals } from './calculations';
import { safeUuid } from './uuid';

export const DEFAULT_TEMPLATE_CONFIG: InvoiceTemplateConfig = {
  versionId: 'tpl-v1',
  versionNumber: 1,
  versionNote: 'Initial Apex Realty Master Template',
  createdAt: '2026-01-01T00:00:00.000Z',
  business: {
    name: 'APEX REALTY',
    tagline: 'Your Business Tagline',
    subtitle: 'Real Estate Sales, Purchase & Rental Consultancy',
    address: '123 Business Avenue, Sample City - 000000',
    phone: '+91 90000 00000',
    email: 'billing@example.com',
    reraNo: 'RERA-000000000',
    pan: 'ABCDE1234F',
    gstin: '',
    logoUrl: '/logo.png',
    logoWidthPx: 92,
    showLogo: true,
    signatureImageUrl: '',
    customHeaderFields: [],
  },
  styles: {
    primaryColor: '#0D1B3D',
    accentColor: '#D4AF5A',
    surfaceHeaderBg: '#F4F4F4',
    zebraBg: '#F2F2F2',
    textColor: '#111827',
    mutedTextColor: '#4B5563',
    borderColor: '#D1D5DB',
    fontFamily: "'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif",
    baseFontSize: 11.5,
    headingScale: 1,
    pagePaddingMm: 12,
    sectionSpacingPx: 12,
    borderRadiusPx: 2,
    borderWidthPx: 1,
    headerAlignment: 'left',
    bannerAlignment: 'center',
    showGoldDividers: true,
  },
  labels: {
    invoiceBannerTitle: 'INVOICE',
    billToHeading: 'Bill to',
    billToAddressLabel: 'Address',
    billToGstLabel: 'GST NO',
    invoiceDetailsHeading: 'INVOICE DETAILS',
    invoiceNoLabel: 'Invoice No.:',
    invoiceDateLabel: 'Invoice Date:',
    dueDateLabel: 'Due Date:',
    paymentTermsLabel: 'Payment Terms:',
    propertySectionHeading: 'PROPERTY / TRANSACTION DETAILS',
    colNoLabel: 'No.',
    colDescriptionLabel: 'Description of Service',
    colDetailsLabel: 'Details / Rate',
    colAmountLabel: 'Amount (₹)',
    subtotalLabel: 'Subtotal',
    discountLabel: 'Less: Discount',
    otherChargesLabel: 'Other Charges',
    totalDueLabel: 'TOTAL DUE (₹)',
    amountInWordsLabel: 'Amount in Words:',
    paymentSectionHeading: 'PAYMENT DETAILS',
    forBusinessText: 'For Apex Realty',
    signatoryText: 'Authorized Signatory',
    footerText: 'Thank you for choosing Apex Realty — Your Business Tagline',
  },
  sections: [
    { id: 'sec-header', type: 'header', title: 'Business Header & Logo', visible: true },
    { id: 'sec-banner', type: 'banner', title: 'Invoice Title Banner', visible: true },
    { id: 'sec-bill', type: 'bill_to_and_meta', title: 'Bill To & Invoice Details', visible: true },
    { id: 'sec-prop', type: 'property_details', title: 'Property / Transaction Details', visible: true },
    { id: 'sec-items', type: 'line_items', title: 'Service Line Items & Totals', visible: true },
    { id: 'sec-words', type: 'amount_in_words', title: 'Amount in Words', visible: true },
    { id: 'sec-pay', type: 'payment_and_signature', title: 'Payment Details & Signatory', visible: true },
    { id: 'sec-foot', type: 'footer', title: 'Footer', visible: true },
  ],
  propertyFields: [
    {
      id: 'pf-addr',
      key: 'propertyAddress',
      label: 'Property Address:',
      visible: true,
      column: 'left',
      placeholder: 'Project / Society, Location',
    },
    {
      id: 'pf-val',
      key: 'propertyValue',
      label: 'Property Value:',
      visible: true,
      column: 'left',
      placeholder: '₹0',
      formatAsCurrency: true,
    },
    {
      id: 'pf-ref',
      key: 'referenceNo',
      label: 'Reference No.:',
      visible: true,
      column: 'left',
      placeholder: '[Agreement/sale deed ref.]',
    },
    {
      id: 'pf-deal',
      key: 'dealType',
      label: 'Deal Type:',
      visible: true,
      column: 'right',
      placeholder: 'Sale / Rent / Lease',
    },
    {
      id: 'pf-tdate',
      key: 'transactionDate',
      label: 'Transaction Date:',
      visible: true,
      column: 'right',
      placeholder: 'YYYY-MM-DD',
    },
    {
      id: 'pf-exec',
      key: 'salesExecutive',
      label: 'Sales Executive:',
      visible: true,
      column: 'right',
      placeholder: 'Executive Name',
    },
  ],
  paymentFields: [
    { id: 'pay-bank', key: 'bankName', label: 'Bank Name:', defaultValue: 'Sample National Bank', visible: true },
    { id: 'pay-accname', key: 'accountName', label: 'Account Name:', defaultValue: 'Authorized Account Holder', visible: true },
    { id: 'pay-accno', key: 'accountNo', label: 'Account No.:', defaultValue: '0000000000', visible: true },
    { id: 'pay-ifsc', key: 'ifscCode', label: 'IFSC Code:', defaultValue: 'SAMP0000001', visible: true },
    { id: 'pay-branch', key: 'branch', label: 'Branch:', defaultValue: 'Main Branch', visible: true },
    { id: 'pay-upi', key: 'upiId', label: 'UPI ID:', defaultValue: 'none', visible: true },
  ],
  defaultPaymentTerms: 'Due on Receipt / 7 Days',
  invoiceNumberPrefix: 'INV-',
};

export function createBlankInvoice(
  invoiceNumber: string,
  template: InvoiceTemplateConfig,
  id?: string,
): InvoiceRecord {
  const today = new Date();
  const due = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
  const isoDate = (d: Date) => d.toISOString().slice(0, 10);

  const paymentDetails: Record<string, string> = {};
  for (const field of template.paymentFields) {
    paymentDetails[field.key] = field.defaultValue;
  }

  const lineItems = [
    { id: 'li-1', description: 'Customer name - ', detailsRate: '', amount: null },
    { id: 'li-2', description: 'Project Name - ', detailsRate: '', amount: null },
    { id: 'li-3', description: 'Wing - ', detailsRate: '', amount: null },
    { id: 'li-4', description: 'Unit No - ', detailsRate: '', amount: null },
    { id: 'li-5', description: 'Consideration value', detailsRate: '', amount: null },
    { id: 'li-6', description: 'Brokerage value', detailsRate: '2%', amount: null },
  ];

  const totals = computeInvoiceTotals(lineItems, 0, 0);
  const now = new Date().toISOString();

  return {
    id: id || safeUuid(),
    invoiceNumber,
    status: 'draft',
    isLocked: false,
    templateVersionId: template.versionId,
    templateSnapshot: structuredClone(template),
    customer: {
      name: '',
      address: '',
      gstin: '',
      phone: '',
      email: '',
    },
    meta: {
      invoiceDate: isoDate(today),
      dueDate: isoDate(due),
      paymentTerms: template.defaultPaymentTerms,
    },
    propertyDetails: {
      propertyAddress: '',
      propertyValue: '',
      referenceNo: '',
      dealType: 'Sale',
      transactionDate: isoDate(today),
      salesExecutive: '',
    },
    lineItems,
    discount: 0,
    otherCharges: 0,
    paymentDetails,
    notes: '',
    totals,
    createdAt: now,
    updatedAt: now,
  };
}
