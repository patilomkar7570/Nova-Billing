export type InvoiceStatus = 'draft' | 'final' | 'archived';

export interface CustomHeaderField {
  id: string;
  label: string;
  value: string;
  visible: boolean;
}

export interface TemplateSectionConfig {
  id: string;
  type:
    | 'header'
    | 'banner'
    | 'bill_to_and_meta'
    | 'property_details'
    | 'line_items'
    | 'amount_in_words'
    | 'payment_and_signature'
    | 'footer'
    | 'custom_text';
  title: string;
  visible: boolean;
  customText?: string;
}

export interface TemplateFieldConfig {
  id: string;
  key: string;
  label: string;
  visible: boolean;
  column: 'left' | 'right';
  placeholder?: string;
  formatAsCurrency?: boolean;
}

export interface PaymentFieldConfig {
  id: string;
  key: string;
  label: string;
  defaultValue: string;
  visible: boolean;
}

export interface InvoiceTemplateStyles {
  primaryColor: string;
  accentColor: string;
  surfaceHeaderBg: string;
  zebraBg: string;
  textColor: string;
  mutedTextColor: string;
  borderColor: string;
  fontFamily: string;
  baseFontSize: number;
  headingScale: number;
  pagePaddingMm: number;
  sectionSpacingPx: number;
  borderRadiusPx: number;
  borderWidthPx: number;
  headerAlignment: 'left' | 'center' | 'right';
  bannerAlignment: 'left' | 'center' | 'right';
  showGoldDividers: boolean;
}

export interface InvoiceTemplateBusiness {
  name: string;
  tagline: string;
  subtitle: string;
  address: string;
  phone: string;
  email: string;
  reraNo: string;
  pan: string;
  gstin: string;
  logoUrl: string;
  logoWidthPx: number;
  showLogo: boolean;
  signatureImageUrl: string;
  customHeaderFields: CustomHeaderField[];
}

export interface InvoiceTemplateLabels {
  invoiceBannerTitle: string;
  billToHeading: string;
  billToAddressLabel: string;
  billToGstLabel: string;
  invoiceDetailsHeading: string;
  invoiceNoLabel: string;
  invoiceDateLabel: string;
  dueDateLabel: string;
  paymentTermsLabel: string;
  propertySectionHeading: string;
  colNoLabel: string;
  colDescriptionLabel: string;
  colDetailsLabel: string;
  colAmountLabel: string;
  subtotalLabel: string;
  discountLabel: string;
  otherChargesLabel: string;
  totalDueLabel: string;
  amountInWordsLabel: string;
  paymentSectionHeading: string;
  forBusinessText: string;
  signatoryText: string;
  footerText: string;
}

export interface InvoiceTemplateConfig {
  versionId: string;
  versionNumber: number;
  versionNote: string;
  createdAt: string;
  business: InvoiceTemplateBusiness;
  styles: InvoiceTemplateStyles;
  labels: InvoiceTemplateLabels;
  sections: TemplateSectionConfig[];
  propertyFields: TemplateFieldConfig[];
  paymentFields: PaymentFieldConfig[];
  defaultPaymentTerms: string;
  invoiceNumberPrefix: string;
}

export interface InvoiceLineItem {
  id: string;
  description: string;
  detailsRate: string;
  amount: number | null;
}

export interface InvoiceCustomer {
  name: string;
  address: string;
  gstin: string;
  phone?: string;
  email?: string;
}

export interface InvoiceMeta {
  invoiceDate: string;
  dueDate: string;
  paymentTerms: string;
}

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  otherCharges: number;
  totalDue: number;
  amountInWords: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  isLocked: boolean;
  templateVersionId: string;
  templateSnapshot: InvoiceTemplateConfig;
  customerId?: string | null;
  customer: InvoiceCustomer;
  meta: InvoiceMeta;
  propertyDetails: Record<string, string>;
  lineItems: InvoiceLineItem[];
  discount: number;
  otherCharges: number;
  paymentDetails: Record<string, string>;
  notes: string;
  totals: InvoiceTotals;
  paidAmount?: number;
  version?: number;
  deviceId?: string;
  syncStatus?: SyncStatus;
  localDraftNumber?: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SyncStatus = 'synced' | 'pending' | 'error';

export type ConnectionState = 'online' | 'offline' | 'syncing' | 'pending' | 'error';

export interface CustomerRecord {
  id: string;
  name: string;
  address: string;
  gstin: string;
  phone: string;
  email: string;
  notes: string;
  version: number;
  deviceId: string;
  syncStatus: SyncStatus;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PaymentMethod = 'Bank Transfer' | 'UPI' | 'Cash' | 'Cheque' | 'Card' | 'Other';

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId?: string | null;
  customerName: string;
  amount: number;
  method: PaymentMethod;
  paymentDate: string;
  referenceNo: string;
  notes: string;
  deviceId: string;
  version: number;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SyncQueueOperation {
  id: string;
  deviceId: string;
  entityType: 'invoice' | 'customer' | 'payment' | 'template';
  recordId: string;
  operationType: 'upsert' | 'delete' | 'lock' | 'archive';
  timestamp: string;
  recordVersion: number;
  payload: unknown;
  retryCount: number;
  lastError?: string | null;
  nextRetryAt?: string | null;
}

export interface ConflictRecord {
  id: string;
  entityType: 'invoice' | 'customer' | 'template';
  recordId: string;
  recordLabel: string;
  localVersion: number;
  serverVersion: number;
  localPayload: unknown;
  serverPayload: unknown;
  detectedAt: string;
  resolvedAt?: string | null;
  resolution?: 'keep_local' | 'keep_server' | 'create_copy' | null;
}

export interface DevicePairingConfig {
  deviceId: string;
  deviceName: string;
  deviceType: 'ios' | 'android' | 'desktop' | 'web';
  pcUrl: string;
  brokerUrl?: string;
  pwaUrl?: string;
  pcHostname?: string;
  deviceToken: string;
  pairedAt: string;
  lastSyncAt: string | null;
  syncCursor: string | null;
  reservedRangeStart?: number | null;
  reservedRangeEnd?: number | null;
  reservedNextSeq?: number | null;
}

export interface PairedDeviceInfo {
  deviceId: string;
  deviceName: string;
  deviceType: string;
  status: 'active' | 'revoked';
  lastSyncAt: string | null;
  reservedRangeStart: number | null;
  reservedRangeEnd: number | null;
  createdAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'staff';
}
