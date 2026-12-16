import { useState, type FormEvent } from 'react';
import { FilePlus2, Pencil, Plus, Search, Trash2, UserCheck, X } from 'lucide-react';
import type { CustomerRecord, InvoiceRecord } from '../../shared/types';
import { formatINR } from '../../shared/indianCurrency';

interface CustomersViewProps {
  customers: CustomerRecord[];
  invoices: InvoiceRecord[];
  darkMode?: boolean;
  onSaveCustomer: (input: {
    id?: string;
    name: string;
    address: string;
    gstin: string;
    phone: string;
    email: string;
    notes: string;
  }) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onCreateInvoiceForCustomer: (customer: CustomerRecord) => void;
}

export function CustomersView({
  customers,
  invoices,
  darkMode = false,
  onSaveCustomer,
  onDeleteCustomer,
  onCreateInvoiceForCustomer,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{
    id?: string;
    name: string;
    address: string;
    gstin: string;
    phone: string;
    email: string;
    notes: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = search.trim()
    ? customers.filter((c) =>
        [c.name, c.phone, c.email, c.gstin, c.address].join(' ').toLowerCase().includes(search.toLowerCase()),
      )
    : customers;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    setSaving(true);
    try {
      await onSaveCustomer(editing);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  const inputCls = `w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D1B3D]/20 ${
    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className={`text-xl font-bold ${darkMode ? 'text-white' : 'text-[#0D1B3D]'}`}>Customers</h1>
          <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            Manage clients offline and create invoices in one tap.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customers..."
              className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg ${
                darkMode ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
          </div>
          <button
            type="button"
            onClick={() =>
              setEditing({ name: '', address: '', gstin: '', phone: '', email: '', notes: '' })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D1B3D] hover:bg-[#152857] text-white text-xs font-semibold cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className={`w-full max-w-md rounded-xl border shadow-2xl overflow-hidden ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <span className="font-bold text-sm">{editing.id ? 'Edit Customer' : 'New Customer'}</span>
              <button type="button" onClick={() => setEditing(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Customer / Company Name *</label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className={inputCls}
                  placeholder="e.g. Sample Client Pvt. Ltd."
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Billing Address</label>
                <textarea
                  rows={2}
                  value={editing.address}
                  onChange={(e) => setEditing({ ...editing, address: e.target.value })}
                  className={inputCls}
                  placeholder="Full address"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium mb-1">Phone</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                    className={inputCls}
                    placeholder="+91 ..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">GSTIN</label>
                  <input
                    type="text"
                    value={editing.gstin}
                    onChange={(e) => setEditing({ ...editing, gstin: e.target.value.toUpperCase() })}
                    className={`${inputCls} uppercase`}
                    placeholder="27A..."
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email</label>
                <input
                  type="email"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  className={inputCls}
                  placeholder="client@example.com"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Notes</label>
                <input
                  type="text"
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-[#0D1B3D] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer List */}
      {filtered.length === 0 ? (
        <div
          className={`rounded-xl border p-10 text-center ${
            darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <UserCheck className="w-8 h-8 mx-auto text-slate-400 mb-2" />
          <p className="text-sm font-medium text-slate-500">No customers found.</p>
          <p className="text-xs text-slate-400 mt-1">Add a customer to auto-fill future invoices offline.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((c) => {
            const custInvoices = invoices.filter(
              (inv) =>
                !inv.deletedAt &&
                (inv.customerId === c.id || inv.customer.name.trim().toLowerCase() === c.name.trim().toLowerCase()),
            );
            const totalBilled = custInvoices.reduce((s, inv) => s + (inv.totals?.totalDue || 0), 0);
            return (
              <div
                key={c.id}
                className={`rounded-xl border p-4 space-y-2.5 ${
                  darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{c.name}</div>
                    {c.phone && <div className="text-xs text-slate-400">{c.phone}</div>}
                    {c.gstin && <div className="text-[11px] text-slate-400">GST: {c.gstin}</div>}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold tabular-nums">₹{formatINR(totalBilled, 0)}</div>
                    <div className="text-[11px] text-slate-400">{custInvoices.length} invoice(s)</div>
                  </div>
                </div>
                {c.address && (
                  <div className={`text-xs line-clamp-2 ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                    {c.address}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onCreateInvoiceForCustomer(c)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1B3D] text-white text-xs font-semibold cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Bill Client</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...c })}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label={`Edit ${c.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteId === c.id ? (
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmDeleteId(null);
                          await onDeleteCustomer(c.id);
                        }}
                        className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(c.id)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:text-red-600 cursor-pointer"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
