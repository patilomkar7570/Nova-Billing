import { useState, type FormEvent } from 'react';
import { CheckCircle2, IndianRupee, Plus, X } from 'lucide-react';
import type { InvoiceRecord, PaymentMethod, PaymentRecord } from '../../shared/types';
import { formatINR } from '../../shared/indianCurrency';

interface PaymentsModalProps {
  invoice: InvoiceRecord;
  payments: PaymentRecord[];
  darkMode?: boolean;
  onClose: () => void;
  onRecordPayment: (input: {
    invoiceId: string;
    invoiceNumber: string;
    customerId?: string | null;
    customerName: string;
    amount: number;
    method: PaymentMethod;
    paymentDate: string;
    referenceNo: string;
    notes: string;
  }) => Promise<void>;
}

const METHODS: PaymentMethod[] = ['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Card', 'Other'];

export function PaymentsModal({
  invoice,
  payments,
  darkMode = false,
  onClose,
  onRecordPayment,
}: PaymentsModalProps) {
  const totalDue = invoice.totals?.totalDue || 0;
  const totalPaid = Math.round(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100;
  const remaining = Math.max(0, Math.round((totalDue - totalPaid) * 100) / 100);

  const [amount, setAmount] = useState(remaining > 0 ? String(remaining) : '');
  const [method, setMethod] = useState<PaymentMethod>('Bank Transfer');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid payment amount greater than 0.');
      return;
    }
    setSaving(true);
    try {
      await onRecordPayment({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId ?? null,
        customerName: invoice.customer.name,
        amount: num,
        method,
        paymentDate,
        referenceNo,
        notes,
      });
      setAmount('');
      setReferenceNo('');
      setNotes('');
    } catch (err) {
      setError((err as Error).message || 'Failed to record payment.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls = `w-full px-3 py-2 text-sm border rounded-lg ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-xl border shadow-2xl overflow-hidden max-h-[90vh] flex flex-col ${
          darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div>
            <div className="font-bold text-sm">Payments — {invoice.invoiceNumber}</div>
            <div className="text-[11px] text-slate-400">{invoice.customer.name || 'Unnamed Client'}</div>
          </div>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Balance Summary */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className={`rounded-lg border p-2.5 ${darkMode ? 'border-slate-800 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
              <div className="text-[10px] text-slate-400 uppercase">Invoice Total</div>
              <div className="text-sm font-bold tabular-nums">₹{formatINR(totalDue, 2)}</div>
            </div>
            <div className={`rounded-lg border p-2.5 ${darkMode ? 'border-slate-800 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
              <div className="text-[10px] text-slate-400 uppercase">Paid</div>
              <div className="text-sm font-bold text-emerald-600 tabular-nums">₹{formatINR(totalPaid, 2)}</div>
            </div>
            <div className={`rounded-lg border p-2.5 ${darkMode ? 'border-slate-800 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
              <div className="text-[10px] text-slate-400 uppercase">Remaining</div>
              <div className="text-sm font-bold text-[#b68d2c] tabular-nums">₹{formatINR(remaining, 2)}</div>
            </div>
          </div>

          {/* Record New Payment Form */}
          <form onSubmit={handleSubmit} className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-xs font-bold flex items-center gap-1.5">
              <IndianRupee className="w-3.5 h-3.5 text-[#D4AF5A]" /> Record New Payment
            </div>
            {error && <div className="text-xs text-red-600">{error}</div>}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium mb-1">Amount (₹) *</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={inputCls}
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Method</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  className={inputCls}
                >
                  {METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Payment Date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Reference / UTR</label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  className={inputCls}
                  placeholder="Optional UTR / Cheque No"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={inputCls}
                placeholder="Optional note"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2 rounded-lg bg-[#0D1B3D] hover:bg-[#152857] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{saving ? 'Recording...' : 'Record Payment'}</span>
            </button>
          </form>

          {/* Payment History List */}
          <div>
            <div className="text-xs font-bold mb-2">Previous Payments ({payments.length})</div>
            {payments.length === 0 ? (
              <p className="text-xs text-slate-400">No payments recorded for this invoice yet.</p>
            ) : (
              <div className="space-y-2">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className={`rounded-lg border p-2.5 text-xs flex items-center justify-between gap-2 ${
                      darkMode ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <div>
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>{p.method}</span>
                        {p.referenceNo && <span className="text-slate-400">• {p.referenceNo}</span>}
                        {p.syncStatus === 'pending' ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">Pending</span>
                        ) : (
                          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {p.paymentDate} {p.notes ? `— ${p.notes}` : ''}
                      </div>
                    </div>
                    <div className="font-bold text-emerald-600 tabular-nums shrink-0">
                      +₹{formatINR(p.amount, 2)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
