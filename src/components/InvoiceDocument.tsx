import { Plus, Trash2 } from 'lucide-react';
import type { InvoiceLineItem, InvoiceRecord, InvoiceTemplateConfig } from '../../shared/types';
import { formatINR } from '../../shared/indianCurrency';
import { computeInvoiceTotals, parseNumericValue, recalculateBrokerageLineItems } from '../../shared/calculations';

interface InvoiceDocumentProps {
  invoice: InvoiceRecord;
  editable?: boolean;
  isPrintOrPdf?: boolean;
  onChange?: (updated: InvoiceRecord) => void;
  onTemplateChange?: (updated: InvoiceTemplateConfig) => void;
  documentRef?: React.RefObject<HTMLDivElement | null>;
}

interface InlineTplTextProps {
  value: string;
  canEditTpl: boolean;
  onSave: (val: string) => void;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
  multiline?: boolean;
}

function InlineTplText({
  value,
  canEditTpl,
  onSave,
  className = '',
  style,
  placeholder = 'Click to edit',
  multiline = false,
}: InlineTplTextProps) {
  if (!canEditTpl) {
    return (
      <span className={className} style={style}>
        {value}
      </span>
    );
  }
  if (multiline) {
    return (
      <textarea
        rows={2}
        value={value}
        onChange={(e) => onSave(e.target.value)}
        placeholder={placeholder}
        title="Click to edit template text"
        className={`bg-transparent border border-transparent hover:border-[#D4AF5A] focus:border-[#0D1B3D] focus:bg-amber-50/40 focus:outline-none rounded px-1 -mx-1 resize-y w-full ${className}`}
        style={style}
      />
    );
  }
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onSave(e.target.value)}
      placeholder={placeholder}
      title="Click to edit template text"
      size={Math.max(value.length || 8, 6)}
      className={`bg-transparent border border-transparent hover:border-[#D4AF5A] focus:border-[#0D1B3D] focus:bg-amber-50/40 focus:outline-none rounded px-1 -mx-1 max-w-full min-w-0 ${className}`}
      style={style}
    />
  );
}

function formatDisplayDate(isoOrRaw: string): string {
  if (!isoOrRaw) return '';
  const m = isoOrRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoOrRaw;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function InvoiceDocument({
  invoice,
  editable = false,
  isPrintOrPdf = false,
  onChange,
  onTemplateChange,
  documentRef,
}: InvoiceDocumentProps) {
  const tpl: InvoiceTemplateConfig = invoice.templateSnapshot;
  const { business, styles, labels } = tpl;
  const canEdit = editable && !invoice.isLocked && Boolean(onChange);
  const canEditTpl = Boolean(onTemplateChange) && !isPrintOrPdf;

  const updateTpl = (patch: Partial<InvoiceTemplateConfig>) => {
    if (!onTemplateChange) return;
    onTemplateChange({ ...tpl, ...patch });
  };

  const updateBusiness = (patch: Partial<InvoiceTemplateConfig['business']>) => {
    updateTpl({ business: { ...business, ...patch } });
  };

  const updateLabel = (key: keyof InvoiceTemplateConfig['labels'], val: string) => {
    updateTpl({ labels: { ...labels, [key]: val } });
  };

  const emit = (patch: Partial<InvoiceRecord>) => {
    if (!onChange) return;
    const next: InvoiceRecord = {
      ...invoice,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const recalcItems = recalculateBrokerageLineItems(next.lineItems, next.propertyDetails?.propertyValue);
    next.lineItems = recalcItems;
    next.totals = computeInvoiceTotals(recalcItems, next.discount, next.otherCharges);
    onChange(next);
  };

  const updateCustomer = (key: keyof InvoiceRecord['customer'], val: string) => {
    emit({ customer: { ...invoice.customer, [key]: val } });
  };

  const updateMeta = (key: keyof InvoiceRecord['meta'], val: string) => {
    emit({ meta: { ...invoice.meta, [key]: val } });
  };

  const updateProperty = (key: string, val: string) => {
    emit({ propertyDetails: { ...invoice.propertyDetails, [key]: val } });
  };

  const updatePayment = (key: string, val: string) => {
    emit({ paymentDetails: { ...invoice.paymentDetails, [key]: val } });
  };

  const updateLineItem = (idx: number, patch: Partial<InvoiceLineItem>) => {
    const nextItems = invoice.lineItems.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    emit({ lineItems: nextItems });
  };

  const addLineItem = () => {
    const nextItems = [
      ...invoice.lineItems,
      { id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, description: '', detailsRate: '', amount: null },
    ];
    emit({ lineItems: nextItems });
  };

  const removeLineItem = (idx: number) => {
    if (invoice.lineItems.length <= 1) return;
    const nextItems = invoice.lineItems.filter((_, i) => i !== idx);
    emit({ lineItems: nextItems });
  };

  const borderStyle = `${styles.borderWidthPx}px solid ${styles.borderColor}`;
  const inputBaseStyle: React.CSSProperties = {
    color: styles.textColor,
    backgroundColor: 'transparent',
    fontFamily: styles.fontFamily,
    fontSize: `${styles.baseFontSize}px`,
  };

  const leftPropFields = tpl.propertyFields.filter((f) => f.visible && f.column === 'left');
  const rightPropFields = tpl.propertyFields.filter((f) => f.visible && f.column === 'right');
  const visiblePaymentFields = tpl.paymentFields.filter((f) => f.visible);

  const renderSection = (sectionId: string) => {
    const sec = tpl.sections.find((s) => s.id === sectionId);
    if (!sec || !sec.visible) return null;

    switch (sec.type) {
      case 'header':
        return (
          <div key={sec.id} className="invoice-section-block" style={{ marginBottom: `${styles.sectionSpacingPx}px` }}>
            <div
              style={{
                display: 'flex',
                justifyContent: styles.headerAlignment === 'center' ? 'center' : 'space-between',
                alignItems: 'flex-start',
                gap: '16px',
                flexWrap: 'wrap',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  textAlign: styles.headerAlignment,
                  flex: '1 1 55%',
                }}
              >
                {business.showLogo && business.logoUrl && (
                  <img
                    src={business.logoUrl}
                    alt={business.name}
                    style={{
                      width: `${business.logoWidthPx}px`,
                      height: 'auto',
                      maxHeight: '96px',
                      objectFit: 'contain',
                      flexShrink: 0,
                    }}
                  />
                )}
                <div>
                  <div
                    style={{
                      fontSize: `${Math.round(20 * styles.headingScale)}px`,
                      fontWeight: 800,
                      color: styles.primaryColor,
                      letterSpacing: '0.03em',
                      lineHeight: 1.15,
                    }}
                  >
                    <InlineTplText
                      value={business.name}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ name: v })}
                      style={{ fontWeight: 800, color: styles.primaryColor }}
                    />
                  </div>
                  {(business.tagline || canEditTpl) && (
                    <div
                      style={{
                        fontSize: `${styles.baseFontSize}px`,
                        fontWeight: 600,
                        color: styles.accentColor,
                        marginTop: '2px',
                      }}
                    >
                      <InlineTplText
                        value={business.tagline}
                        canEditTpl={canEditTpl}
                        onSave={(v) => updateBusiness({ tagline: v })}
                        placeholder="Tagline"
                        style={{ fontWeight: 600, color: styles.accentColor }}
                      />
                    </div>
                  )}
                  {(business.subtitle || canEditTpl) && (
                    <div
                      style={{
                        fontSize: `${Math.max(10, styles.baseFontSize - 1)}px`,
                        color: styles.mutedTextColor,
                        marginTop: '2px',
                      }}
                    >
                      <InlineTplText
                        value={business.subtitle}
                        canEditTpl={canEditTpl}
                        onSave={(v) => updateBusiness({ subtitle: v })}
                        placeholder="Subtitle / Services"
                        style={{ color: styles.mutedTextColor }}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div
                style={{
                  flex: '1 1 38%',
                  textAlign: styles.headerAlignment === 'center' ? 'center' : 'right',
                  fontSize: `${Math.max(10, styles.baseFontSize - 0.5)}px`,
                  color: styles.textColor,
                  lineHeight: 1.5,
                }}
              >
                {(business.address || canEditTpl) && (
                  <div>
                    Address-{' '}
                    <InlineTplText
                      value={business.address}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ address: v })}
                      placeholder="Business Address"
                    />
                  </div>
                )}
                {(business.phone || canEditTpl) && (
                  <div>
                    Phone:{' '}
                    <InlineTplText
                      value={business.phone}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ phone: v })}
                      placeholder="Phone"
                    />
                  </div>
                )}
                {(business.email || canEditTpl) && (
                  <div>
                    Email -{' '}
                    <InlineTplText
                      value={business.email}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ email: v })}
                      placeholder="Email"
                    />
                  </div>
                )}
                {(business.reraNo || canEditTpl) && (
                  <div>
                    RERA reg no-{' '}
                    <InlineTplText
                      value={business.reraNo}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ reraNo: v })}
                      placeholder="RERA No."
                    />
                  </div>
                )}
                {(business.pan || canEditTpl) && (
                  <div>
                    PAN -{' '}
                    <InlineTplText
                      value={business.pan}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ pan: v })}
                      placeholder="PAN"
                    />
                  </div>
                )}
                {(business.gstin || canEditTpl) && (
                  <div>
                    GSTIN -{' '}
                    <InlineTplText
                      value={business.gstin}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateBusiness({ gstin: v })}
                      placeholder="Optional GSTIN"
                    />
                  </div>
                )}
                {business.customHeaderFields
                  .filter((cf) => cf.visible)
                  .map((cf) => (
                    <div key={cf.id}>
                      {cf.label} {cf.value}
                    </div>
                  ))}
              </div>
            </div>

            {styles.showGoldDividers && (
              <div
                style={{
                  height: '4px',
                  backgroundColor: styles.accentColor,
                  marginTop: '10px',
                  borderRadius: '1px',
                }}
              />
            )}
          </div>
        );

      case 'banner':
        return (
          <div
            key={sec.id}
            className="invoice-section-block"
            style={{
              backgroundColor: styles.primaryColor,
              color: '#FFFFFF',
              textAlign: styles.bannerAlignment,
              padding: '7px 14px',
              fontSize: `${Math.round(15 * styles.headingScale)}px`,
              fontWeight: 700,
              letterSpacing: '0.14em',
              borderRadius: `${styles.borderRadiusPx}px`,
              marginBottom: `${styles.sectionSpacingPx}px`,
            }}
          >
            <InlineTplText
              value={labels.invoiceBannerTitle}
              canEditTpl={canEditTpl}
              onSave={(v) => updateLabel('invoiceBannerTitle', v)}
              style={{ color: '#FFFFFF', fontWeight: 700, textAlign: styles.bannerAlignment }}
            />
          </div>
        );

      case 'bill_to_and_meta':
        return (
          <div
            key={sec.id}
            className="invoice-section-block invoice-grid-2col"
            style={{
              display: 'grid',
              gridTemplateColumns: '1.15fr 0.85fr',
              gap: '14px',
              marginBottom: `${styles.sectionSpacingPx}px`,
            }}
          >
            {/* Left: Bill To */}
            <div
              style={{
                border: borderStyle,
                borderRadius: `${styles.borderRadiusPx}px`,
                padding: '8px 10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '6px' }}>
                <span style={{ fontWeight: 700, color: styles.primaryColor, whiteSpace: 'nowrap' }}>
                  <InlineTplText
                    value={labels.billToHeading}
                    canEditTpl={canEditTpl}
                    onSave={(v) => updateLabel('billToHeading', v)}
                  />{' '}
                  -
                </span>
                {canEdit ? (
                  <input
                    type="text"
                    value={invoice.customer.name}
                    onChange={(e) => updateCustomer('name', e.target.value)}
                    placeholder="Customer / Developer Name"
                    aria-label="Customer Name"
                    className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none font-semibold px-1 py-0.5"
                    style={inputBaseStyle}
                  />
                ) : (
                  <span style={{ fontWeight: 700 }}>{invoice.customer.name || '—'}</span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginBottom: '6px' }}>
                <span style={{ fontWeight: 600, color: styles.mutedTextColor, whiteSpace: 'nowrap' }}>
                  <InlineTplText
                    value={labels.billToAddressLabel}
                    canEditTpl={canEditTpl}
                    onSave={(v) => updateLabel('billToAddressLabel', v)}
                  />
                  :
                </span>
                {canEdit ? (
                  <textarea
                    rows={2}
                    value={invoice.customer.address}
                    onChange={(e) => updateCustomer('address', e.target.value)}
                    placeholder="Full billing address, city, state, PIN"
                    aria-label="Billing Address"
                    className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none resize-none px-1 py-0.5"
                    style={inputBaseStyle}
                  />
                ) : (
                  <span style={{ whiteSpace: 'pre-wrap' }}>{invoice.customer.address || '—'}</span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span style={{ fontWeight: 600, color: styles.mutedTextColor, whiteSpace: 'nowrap' }}>
                  <InlineTplText
                    value={labels.billToGstLabel}
                    canEditTpl={canEditTpl}
                    onSave={(v) => updateLabel('billToGstLabel', v)}
                  />
                  :
                </span>
                {canEdit ? (
                  <input
                    type="text"
                    value={invoice.customer.gstin}
                    onChange={(e) => updateCustomer('gstin', e.target.value.toUpperCase())}
                    placeholder="Optional GSTIN"
                    aria-label="Customer GSTIN"
                    className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5 uppercase"
                    style={inputBaseStyle}
                  />
                ) : (
                  <span>{invoice.customer.gstin || '—'}</span>
                )}
              </div>
            </div>

            {/* Right: Invoice Details */}
            <div
              style={{
                border: borderStyle,
                borderRadius: `${styles.borderRadiusPx}px`,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  backgroundColor: styles.surfaceHeaderBg,
                  color: styles.primaryColor,
                  fontWeight: 700,
                  padding: '5px 10px',
                  borderBottom: borderStyle,
                  fontSize: `${styles.baseFontSize}px`,
                }}
              >
                <InlineTplText
                  value={labels.invoiceDetailsHeading}
                  canEditTpl={canEditTpl}
                  onSave={(v) => updateLabel('invoiceDetailsHeading', v)}
                />
              </div>
              <div style={{ padding: '6px 10px', display: 'grid', rowGap: '4px' }}>
                <div className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                    <InlineTplText
                      value={labels.invoiceNoLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('invoiceNoLabel', v)}
                    />
                  </span>
                  {canEdit ? (
                    <input
                      type="text"
                      value={invoice.invoiceNumber}
                      onChange={(e) => emit({ invoiceNumber: e.target.value })}
                      aria-label="Invoice Number"
                      className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none font-bold px-1 py-0.5"
                      style={{ ...inputBaseStyle, color: styles.primaryColor }}
                    />
                  ) : (
                    <span style={{ fontWeight: 700, color: styles.primaryColor }}>{invoice.invoiceNumber}</span>
                  )}
                </div>

                <div className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                    <InlineTplText
                      value={labels.invoiceDateLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('invoiceDateLabel', v)}
                    />
                  </span>
                  {canEdit ? (
                    <input
                      type="date"
                      value={invoice.meta.invoiceDate}
                      onChange={(e) => updateMeta('invoiceDate', e.target.value)}
                      aria-label="Invoice Date"
                      className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5"
                      style={inputBaseStyle}
                    />
                  ) : (
                    <span>{formatDisplayDate(invoice.meta.invoiceDate) || '—'}</span>
                  )}
                </div>

                <div className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                    <InlineTplText
                      value={labels.dueDateLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('dueDateLabel', v)}
                    />
                  </span>
                  {canEdit ? (
                    <input
                      type="date"
                      value={invoice.meta.dueDate}
                      onChange={(e) => updateMeta('dueDate', e.target.value)}
                      aria-label="Due Date"
                      className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5"
                      style={inputBaseStyle}
                    />
                  ) : (
                    <span>{formatDisplayDate(invoice.meta.dueDate) || '—'}</span>
                  )}
                </div>

                <div className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '110px 1fr', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                    <InlineTplText
                      value={labels.paymentTermsLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('paymentTermsLabel', v)}
                    />
                  </span>
                  {canEdit ? (
                    <input
                      type="text"
                      value={invoice.meta.paymentTerms}
                      onChange={(e) => updateMeta('paymentTerms', e.target.value)}
                      aria-label="Payment Terms"
                      className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5"
                      style={inputBaseStyle}
                    />
                  ) : canEditTpl ? (
                    <InlineTplText
                      value={tpl.defaultPaymentTerms}
                      canEditTpl={true}
                      onSave={(v) => updateTpl({ defaultPaymentTerms: v })}
                      placeholder="Default Payment Terms"
                    />
                  ) : (
                    <span>{invoice.meta.paymentTerms || '—'}</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        );

      case 'property_details':
        return (
          <div
            key={sec.id}
            className="invoice-section-block"
            style={{
              border: borderStyle,
              borderRadius: `${styles.borderRadiusPx}px`,
              overflow: 'hidden',
              marginBottom: `${styles.sectionSpacingPx}px`,
            }}
          >
            <div
              style={{
                backgroundColor: styles.surfaceHeaderBg,
                color: styles.primaryColor,
                fontWeight: 700,
                padding: '5px 10px',
                borderBottom: borderStyle,
              }}
            >
              <InlineTplText
                value={labels.propertySectionHeading}
                canEditTpl={canEditTpl}
                onSave={(v) => updateLabel('propertySectionHeading', v)}
              />
            </div>
            <div
              className="invoice-grid-2col"
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '14px',
                padding: '8px 10px',
              }}
            >
              <div style={{ display: 'grid', rowGap: '5px' }}>
                {leftPropFields.map((field) => {
                  const val = invoice.propertyDetails[field.key] || '';
                  const parsedNum = field.formatAsCurrency ? parseNumericValue(val) : null;
                  return (
                    <div key={field.id} className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '125px 1fr', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                        <InlineTplText
                          value={field.label}
                          canEditTpl={canEditTpl}
                          onSave={(v) =>
                            updateTpl({
                              propertyFields: tpl.propertyFields.map((f) => (f.id === field.id ? { ...f, label: v } : f)),
                            })
                          }
                        />
                      </span>
                      {canEdit ? (
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => updateProperty(field.key, e.target.value)}
                          placeholder={field.placeholder || ''}
                          className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5"
                          style={inputBaseStyle}
                        />
                      ) : (
                        <span>{parsedNum !== null ? `₹${formatINR(parsedNum, 0)}` : val || '—'}</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'grid', rowGap: '5px' }}>
                {rightPropFields.map((field) => {
                  const val = invoice.propertyDetails[field.key] || '';
                  const isDate = field.key.toLowerCase().includes('date');
                  return (
                    <div key={field.id} className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '125px 1fr', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                        <InlineTplText
                          value={field.label}
                          canEditTpl={canEditTpl}
                          onSave={(v) =>
                            updateTpl({
                              propertyFields: tpl.propertyFields.map((f) => (f.id === field.id ? { ...f, label: v } : f)),
                            })
                          }
                        />
                      </span>
                      {canEdit ? (
                        <input
                          type={isDate ? 'date' : 'text'}
                          value={val}
                          onChange={(e) => updateProperty(field.key, e.target.value)}
                          placeholder={field.placeholder || ''}
                          className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5"
                          style={inputBaseStyle}
                        />
                      ) : (
                        <span>{isDate ? formatDisplayDate(val) : val || '—'}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );

      case 'line_items':
        return (
          <div key={sec.id} className={isPrintOrPdf ? '' : 'invoice-table-scroll'} style={{ marginBottom: `${styles.sectionSpacingPx}px` }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                border: borderStyle,
              }}
            >
              <thead>
                <tr style={{ backgroundColor: styles.primaryColor, color: '#FFFFFF' }}>
                  <th style={{ width: '42px', padding: '7px 6px', textAlign: 'center', fontWeight: 700, borderRight: '1px solid rgba(255,255,255,0.2)' }}>
                    <InlineTplText
                      value={labels.colNoLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('colNoLabel', v)}
                      style={{ color: '#FFFFFF', fontWeight: 700, textAlign: 'center' }}
                    />
                  </th>
                  <th style={{ padding: '7px 10px', textAlign: 'left', fontWeight: 700, borderRight: '1px solid rgba(255,255,255,0.2)' }}>
                    <InlineTplText
                      value={labels.colDescriptionLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('colDescriptionLabel', v)}
                      style={{ color: '#FFFFFF', fontWeight: 700 }}
                    />
                  </th>
                  <th style={{ width: '165px', padding: '7px 10px', textAlign: 'left', fontWeight: 700, borderRight: '1px solid rgba(255,255,255,0.2)' }}>
                    <InlineTplText
                      value={labels.colDetailsLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('colDetailsLabel', v)}
                      style={{ color: '#FFFFFF', fontWeight: 700 }}
                    />
                  </th>
                  <th style={{ width: '130px', padding: '7px 10px', textAlign: 'right', fontWeight: 700 }}>
                    <InlineTplText
                      value={labels.colAmountLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('colAmountLabel', v)}
                      style={{ color: '#FFFFFF', fontWeight: 700, textAlign: 'right' }}
                    />
                  </th>
                  {canEdit && <th className="no-print" style={{ width: '32px' }} />}
                </tr>
              </thead>
              <tbody>
                {invoice.lineItems.map((item, idx) => (
                  <tr
                    key={item.id}
                    className="invoice-line-row"
                    style={{
                      backgroundColor: idx === 0 ? styles.zebraBg : '#FFFFFF',
                      borderBottom: borderStyle,
                    }}
                  >
                    <td style={{ padding: '6px', textAlign: 'center', borderRight: borderStyle, color: styles.mutedTextColor }}>
                      {idx + 1}
                    </td>
                    <td style={{ padding: '5px 8px', borderRight: borderStyle }}>
                      {canEdit ? (
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => updateLineItem(idx, { description: e.target.value })}
                          placeholder="Service or item description"
                          className="w-full focus:outline-none focus:bg-amber-50/40 px-1 py-0.5 rounded"
                          style={inputBaseStyle}
                        />
                      ) : (
                        <span>
                          {!item.description.trim()
                            ? '—'
                            : item.description.trim().endsWith('-')
                              ? `${item.description.trim()} —`
                              : item.description}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '5px 8px', borderRight: borderStyle }}>
                      {canEdit ? (
                        <input
                          type="text"
                          value={item.detailsRate}
                          onChange={(e) => updateLineItem(idx, { detailsRate: e.target.value })}
                          placeholder="e.g. 2% or value"
                          className="w-full focus:outline-none focus:bg-amber-50/40 px-1 py-0.5 rounded"
                          style={inputBaseStyle}
                        />
                      ) : (
                        <span>{item.detailsRate.trim() || '—'}</span>
                      )}
                    </td>
                    <td style={{ padding: '5px 8px', textAlign: 'right' }}>
                      {canEdit ? (
                        <input
                          type="number"
                          step="0.01"
                          value={item.amount === null ? '' : item.amount}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateLineItem(idx, { amount: raw === '' ? null : Number(raw) });
                          }}
                          placeholder="0.00"
                          className="w-full text-right focus:outline-none focus:bg-amber-50/40 px-1 py-0.5 rounded tabular-nums"
                          style={inputBaseStyle}
                        />
                      ) : (
                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {item.amount !== null && item.amount !== 0 ? formatINR(item.amount, 2) : '—'}
                        </span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="no-print" style={{ textAlign: 'center', padding: '2px' }}>
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          disabled={invoice.lineItems.length <= 1}
                          title="Remove row"
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}

                {/* Subtotal */}
                <tr className="invoice-line-row" style={{ borderBottom: borderStyle }}>
                  <td colSpan={2} style={{ borderRight: borderStyle, padding: '5px 8px' }}>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={addLineItem}
                        className="no-print inline-flex items-center gap-1 text-xs font-medium text-[#0D1B3D] hover:text-[#1d3575] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Line Item
                      </button>
                    )}
                  </td>
                  <td style={{ padding: '6px 10px', fontWeight: 600, borderRight: borderStyle, textAlign: 'right' }}>
                    <InlineTplText
                      value={labels.subtotalLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('subtotalLabel', v)}
                      style={{ fontWeight: 600, textAlign: 'right' }}
                    />
                  </td>
                  <td style={{ padding: '6px 10px', fontWeight: 600, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {formatINR(invoice.totals.subtotal, 2)}
                  </td>
                  {canEdit && <td className="no-print" />}
                </tr>

                {/* Other Charges (shown only in template editor or if non-zero) */}
                {(canEditTpl || invoice.otherCharges > 0) && (
                  <tr className="invoice-line-row" style={{ borderBottom: borderStyle }}>
                    <td colSpan={2} style={{ borderRight: borderStyle }} />
                    <td style={{ padding: '5px 10px', borderRight: borderStyle, textAlign: 'right', color: styles.mutedTextColor }}>
                      <InlineTplText
                        value={labels.otherChargesLabel}
                        canEditTpl={canEditTpl}
                        onSave={(v) => updateLabel('otherChargesLabel', v)}
                        style={{ color: styles.mutedTextColor, textAlign: 'right' }}
                      />
                    </td>
                    <td style={{ padding: '5px 10px', textAlign: 'right' }}>
                      {canEdit ? (
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={invoice.otherCharges || ''}
                          onChange={(e) => emit({ otherCharges: Number(e.target.value) || 0 })}
                          placeholder="0.00"
                          className="w-full text-right focus:outline-none focus:bg-amber-50/40 px-1 py-0.5 rounded tabular-nums"
                          style={inputBaseStyle}
                        />
                      ) : (
                        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatINR(invoice.otherCharges, 2)}</span>
                      )}
                    </td>
                    {canEdit && <td className="no-print" />}
                  </tr>
                )}

                {/* Less: Discount */}
                <tr className="invoice-line-row" style={{ borderBottom: borderStyle }}>
                  <td colSpan={2} style={{ borderRight: borderStyle }} />
                  <td style={{ padding: '5px 10px', borderRight: borderStyle, textAlign: 'right', color: styles.mutedTextColor }}>
                    <InlineTplText
                      value={labels.discountLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('discountLabel', v)}
                      style={{ color: styles.mutedTextColor, textAlign: 'right' }}
                    />
                  </td>
                  <td style={{ padding: '5px 10px', textAlign: 'right' }}>
                    {canEdit ? (
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={invoice.discount || ''}
                        onChange={(e) => emit({ discount: Number(e.target.value) || 0 })}
                        placeholder="0.00"
                        className="w-full text-right focus:outline-none focus:bg-amber-50/40 px-1 py-0.5 rounded tabular-nums"
                        style={inputBaseStyle}
                      />
                    ) : (
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {invoice.discount > 0 ? formatINR(invoice.discount, 2) : '—'}
                      </span>
                    )}
                  </td>
                  {canEdit && <td className="no-print" />}
                </tr>

                {/* TOTAL DUE */}
                <tr className="invoice-line-row" style={{ backgroundColor: styles.primaryColor, color: '#FFFFFF' }}>
                  <td colSpan={2} />
                  <td style={{ padding: '8px 10px', fontWeight: 700, textAlign: 'right', letterSpacing: '0.02em' }}>
                    <InlineTplText
                      value={labels.totalDueLabel}
                      canEditTpl={canEditTpl}
                      onSave={(v) => updateLabel('totalDueLabel', v)}
                      style={{ color: '#FFFFFF', fontWeight: 700, textAlign: 'right' }}
                    />
                  </td>
                  <td style={{ padding: '8px 10px', fontWeight: 800, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {formatINR(invoice.totals.totalDue, 2)}
                  </td>
                  {canEdit && <td className="no-print" />}
                </tr>
              </tbody>
            </table>
          </div>
        );

      case 'amount_in_words':
        return (
          <div
            key={sec.id}
            className="invoice-section-block"
            style={{
              border: borderStyle,
              borderRadius: `${styles.borderRadiusPx}px`,
              padding: '7px 10px',
              marginBottom: `${styles.sectionSpacingPx}px`,
              display: 'flex',
              alignItems: 'baseline',
              gap: '8px',
              backgroundColor: '#FAFAFA',
            }}
          >
            <span style={{ fontWeight: 700, color: styles.primaryColor, whiteSpace: 'nowrap' }}>
              <InlineTplText
                value={labels.amountInWordsLabel}
                canEditTpl={canEditTpl}
                onSave={(v) => updateLabel('amountInWordsLabel', v)}
                style={{ fontWeight: 700, color: styles.primaryColor }}
              />
            </span>
            <span style={{ fontWeight: 700, color: styles.textColor }}>{invoice.totals.amountInWords}</span>
          </div>
        );

      case 'payment_and_signature':
        return (
          <div
            key={sec.id}
            className="invoice-section-block invoice-grid-2col"
            style={{
              display: 'grid',
              gridTemplateColumns: '1.15fr 0.85fr',
              gap: '16px',
              marginBottom: `${styles.sectionSpacingPx}px`,
              alignItems: 'stretch',
            }}
          >
            <div
              style={{
                border: borderStyle,
                borderRadius: `${styles.borderRadiusPx}px`,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  backgroundColor: styles.surfaceHeaderBg,
                  color: styles.primaryColor,
                  fontWeight: 700,
                  padding: '5px 10px',
                  borderBottom: borderStyle,
                }}
              >
                <InlineTplText
                  value={labels.paymentSectionHeading}
                  canEditTpl={canEditTpl}
                  onSave={(v) => updateLabel('paymentSectionHeading', v)}
                />
              </div>
              <div style={{ padding: '7px 10px', display: 'grid', rowGap: '4px' }}>
                {visiblePaymentFields.map((pf) => {
                  const val = invoice.paymentDetails[pf.key] ?? pf.defaultValue;
                  return (
                    <div key={pf.id} className="invoice-field-row" style={{ display: 'grid', gridTemplateColumns: '115px 1fr', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontWeight: 600, color: styles.mutedTextColor }}>
                        <InlineTplText
                          value={pf.label}
                          canEditTpl={canEditTpl}
                          onSave={(v) =>
                            updateTpl({
                              paymentFields: tpl.paymentFields.map((f) => (f.id === pf.id ? { ...f, label: v } : f)),
                            })
                          }
                        />
                      </span>
                      {canEdit ? (
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => updatePayment(pf.key, e.target.value)}
                          className="w-full border-b border-dashed border-slate-300 focus:border-[#0D1B3D] focus:outline-none px-1 py-0.5"
                          style={inputBaseStyle}
                        />
                      ) : canEditTpl ? (
                        <InlineTplText
                          value={pf.defaultValue}
                          canEditTpl={true}
                          onSave={(v) =>
                            updateTpl({
                              paymentFields: tpl.paymentFields.map((f) =>
                                f.id === pf.id ? { ...f, defaultValue: v } : f,
                              ),
                            })
                          }
                          placeholder="Default value"
                        />
                      ) : (
                        <span>{val?.trim() || '—'}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                textAlign: 'right',
                padding: '6px 4px',
              }}
            >
              <div style={{ fontWeight: 700, color: styles.primaryColor }}>
                <InlineTplText
                  value={labels.forBusinessText}
                  canEditTpl={canEditTpl}
                  onSave={(v) => updateLabel('forBusinessText', v)}
                  style={{ fontWeight: 700, color: styles.primaryColor, textAlign: 'right' }}
                />
              </div>
              {business.signatureImageUrl ? (
                <img
                  src={business.signatureImageUrl}
                  alt="Signature"
                  style={{ maxHeight: '54px', maxWidth: '150px', objectFit: 'contain', margin: '8px 0' }}
                />
              ) : (
                <div style={{ height: '48px' }} />
              )}
              <div
                style={{
                  borderTop: `1px solid ${styles.borderColor}`,
                  paddingTop: '4px',
                  minWidth: '160px',
                  fontWeight: 600,
                  color: styles.mutedTextColor,
                }}
              >
                <InlineTplText
                  value={labels.signatoryText}
                  canEditTpl={canEditTpl}
                  onSave={(v) => updateLabel('signatoryText', v)}
                  style={{ fontWeight: 600, color: styles.mutedTextColor, textAlign: 'right' }}
                />
              </div>
            </div>
          </div>
        );

      case 'footer':
        return (
          <div key={sec.id} className="invoice-section-block" style={{ marginTop: '8px' }}>
            {styles.showGoldDividers && (
              <div
                style={{
                  height: '4px',
                  backgroundColor: styles.accentColor,
                  marginBottom: '8px',
                  borderRadius: '1px',
                }}
              />
            )}
            <div
              style={{
                textAlign: 'center',
                fontWeight: 600,
                color: styles.primaryColor,
                fontSize: `${styles.baseFontSize}px`,
              }}
            >
              <InlineTplText
                value={labels.footerText}
                canEditTpl={canEditTpl}
                onSave={(v) => updateLabel('footerText', v)}
                multiline={true}
                style={{ fontWeight: 600, color: styles.primaryColor, textAlign: 'center' }}
              />
            </div>
          </div>
        );

      case 'custom_text':
        return (
          <div
            key={sec.id}
            className="invoice-section-block"
            style={{
              border: borderStyle,
              borderRadius: `${styles.borderRadiusPx}px`,
              padding: '8px 10px',
              marginBottom: `${styles.sectionSpacingPx}px`,
              position: 'relative',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
              {(sec.title || canEditTpl) && (
                <div style={{ fontWeight: 700, color: styles.primaryColor, flex: 1 }}>
                  <InlineTplText
                    value={sec.title}
                    canEditTpl={canEditTpl}
                    onSave={(v) =>
                      updateTpl({
                        sections: tpl.sections.map((s) => (s.id === sec.id ? { ...s, title: v } : s)),
                      })
                    }
                    placeholder="Section Title"
                    style={{ fontWeight: 700, color: styles.primaryColor }}
                  />
                </div>
              )}
              {canEditTpl && (
                <button
                  type="button"
                  onClick={() =>
                    updateTpl({
                      sections: tpl.sections.filter((s) => s.id !== sec.id),
                    })
                  }
                  title="Remove custom note block"
                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {canEditTpl ? (
              <InlineTplText
                value={sec.customText || ''}
                canEditTpl={true}
                multiline={true}
                onSave={(v) =>
                  updateTpl({
                    sections: tpl.sections.map((s) => (s.id === sec.id ? { ...s, customText: v } : s)),
                  })
                }
                placeholder="Click to enter custom terms or notes"
                style={{ color: styles.textColor }}
              />
            ) : (
              <div style={{ whiteSpace: 'pre-wrap', color: styles.textColor }}>{sec.customText || ''}</div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      ref={documentRef}
      className={`invoice-paper ${isPrintOrPdf ? 'border-0 shadow-none' : 'invoice-paper--screen shadow-md border border-slate-200'} mx-auto`}
      style={{
        padding: `${styles.pagePaddingMm}mm`,
        minHeight: isPrintOrPdf ? 'auto' : undefined,
        fontFamily: styles.fontFamily,
        fontSize: `${styles.baseFontSize}px`,
        color: styles.textColor,
        backgroundColor: '#FFFFFF',
      }}
    >
      {tpl.sections.map((sec) => renderSection(sec.id))}
    </div>
  );
}
