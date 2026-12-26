import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { daysAgoISO, formatINR, startOfMonthISO, todayISO } from '../lib/format.ts';
import { DEFAULT_EXPENSE_CATEGORIES, type ExpenseRecord } from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface ExpensesViewProps {
  onChanged: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function ExpensesView({ onChanged, onToast }: ExpensesViewProps) {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [records, setRecords] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Electricity');
  const [customCategory, setCustomCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayISO());
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const range = useMemo(() => {
    const today = todayISO();
    if (period === 'daily') return { from: today, to: today };
    if (period === 'weekly') return { from: daysAgoISO(6), to: today };
    return { from: startOfMonthISO(), to: today };
  }, [period]);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ from: range.from, to: range.to });
      if (categoryFilter !== 'ALL') q.set('category', categoryFilter);
      const res = await authFetch(`/api/expenses?${q.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load expenses.');
      setRecords((data.expenses ?? []) as ExpenseRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load expenses.', 'error');
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, categoryFilter, onToast]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const totalAmount = useMemo(() => records.reduce((s, r) => s + r.amount, 0), [records]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setCategory('Electricity');
    setCustomCategory('');
    setAmount('');
    setExpenseDate(todayISO());
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (r: ExpenseRecord) => {
    setEditing(r);
    setName(r.name);
    const isBuiltIn = (DEFAULT_EXPENSE_CATEGORIES as readonly string[]).includes(r.category);
    setCategory(isBuiltIn ? r.category : '__CUSTOM__');
    setCustomCategory(isBuiltIn ? '' : r.category);
    setAmount(String(r.amount));
    setExpenseDate(r.expenseDate);
    setDescription(r.description);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory = category === '__CUSTOM__' ? customCategory.trim() : category;
    if (!resolvedCategory) {
      onToast('Enter a custom expense category name.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(editing ? `/api/expenses/${editing.id}` : '/api/expenses', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: name.trim(),
          category: resolvedCategory,
          amount: Number(amount),
          expenseDate,
          description: description.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save expense.');
      setModalOpen(false);
      await loadExpenses();
      onChanged();
      onToast(editing ? 'Expense updated.' : 'Operating expense recorded.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to save expense.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete expense.');
      setDeleteTarget(null);
      await loadExpenses();
      onChanged();
      onToast('Expense deleted.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to delete expense.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`min-h-[36px] rounded-md px-3 text-xs font-medium capitalize whitespace-nowrap ${
                  period === p ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
          >
            <option value="ALL">All Categories</option>
            {DEFAULT_EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Expense
        </button>
      </div>

      <div className="flex items-baseline justify-between rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div>
          <p className="text-xs text-slate-500">
            Total {period} operating expenses ({range.from} to {range.to})
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatINR(totalAmount, true)}
          </p>
        </div>
        <span className="text-xs text-slate-500">{records.length} entries</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading expenses...</div>
        ) : records.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">No expenses logged for this period</p>
            <p className="mt-1 text-xs text-slate-500">Track electricity, water, rent, transport, labour, packaging, and custom bills.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Expense Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Recorded By</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">{r.expenseDate}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {r.name}
                      {r.description && <span className="block text-[11px] font-normal text-slate-500">{r.description}</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.category}
                      {r.sourceType === 'CYLINDER' && <span className="ml-1 text-slate-400">· Auto-synced</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatINR(r.amount, true)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 truncate max-w-[140px]">{r.recordedByEmail}</td>
                    <td className="px-4 py-3 text-right">
                      {r.sourceType === 'CYLINDER' ? (
                        <span className="text-[11px] text-slate-400">Edit in Cylinders</span>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => openEdit(r)} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100">
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(r)} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editing ? 'Edit Expense' : 'Add Operating Expense'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Expense Name</label>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Monthly shop rent, EB bill" className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
                    {DEFAULT_EXPENSE_CATEGORIES.filter((c) => c !== 'LPG Cylinder').map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                    <option value="__CUSTOM__">Custom Category...</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Amount (₹)</label>
                  <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums" />
                </div>
              </div>
              {category === '__CUSTOM__' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Custom Category Name</label>
                  <input type="text" required value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} placeholder="e.g. Cleaning supplies" className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Date</label>
                <input type="date" required value={expenseDate} max={todayISO()} onChange={(e) => setExpenseDate(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Description (Optional)</label>
                <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Receipt or payment note" className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="min-h-[42px] rounded-lg bg-[#0F5132] px-5 text-sm font-medium text-white hover:bg-[#146C43]">
                  {saving ? 'Saving...' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete operating expense?"
        description={`Remove "${deleteTarget?.name ?? ''}" (${formatINR(deleteTarget?.amount ?? 0, true)}) from your expense ledger?`}
        confirmLabel="Delete"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
