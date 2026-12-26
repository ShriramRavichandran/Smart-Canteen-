import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatINR, startOfMonthISO, todayISO } from '../lib/format.ts';
import type { CylinderRecord } from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface CylindersViewProps {
  onChanged: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function CylindersView({ onChanged, onToast }: CylindersViewProps) {
  const [records, setRecords] = useState<CylinderRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CylinderRecord | null>(null);
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [startDate, setStartDate] = useState(todayISO());
  const [replacementDate, setReplacementDate] = useState('');
  const [cylinderCount, setCylinderCount] = useState('1');
  const [cost, setCost] = useState('');
  const [supplier, setSupplier] = useState('');
  const [estimatedDays, setEstimatedDays] = useState('15');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CylinderRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/cylinders');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load cylinders.');
      setRecords((data.cylinders ?? []) as CylinderRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load cylinders.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const monthStart = startOfMonthISO();
  const stats = useMemo(() => {
    const monthSpend = records
      .filter((r) => r.purchaseDate >= monthStart)
      .reduce((s, r) => s + r.cost, 0);
    const monthCount = records
      .filter((r) => r.purchaseDate >= monthStart)
      .reduce((s, r) => s + r.cylinderCount, 0);
    const active = records.find((r) => !r.replacementDate) ?? null;
    return { monthSpend, monthCount, active };
  }, [records, monthStart]);

  const openAdd = () => {
    setEditing(null);
    setPurchaseDate(todayISO());
    setStartDate(todayISO());
    setReplacementDate('');
    setCylinderCount('1');
    setCost('');
    setSupplier('');
    setEstimatedDays('15');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (r: CylinderRecord) => {
    setEditing(r);
    setPurchaseDate(r.purchaseDate);
    setStartDate(r.startDate ?? r.purchaseDate);
    setReplacementDate(r.replacementDate ?? '');
    setCylinderCount(String(r.cylinderCount));
    setCost(String(r.cost));
    setSupplier(r.supplier);
    setEstimatedDays(String(r.estimatedDays));
    setNotes(r.notes);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch(editing ? `/api/cylinders/${editing.id}` : '/api/cylinders', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          purchaseDate,
          startDate: startDate || null,
          replacementDate: replacementDate || null,
          cylinderCount: Number(cylinderCount) || 1,
          cost: Number(cost),
          supplier: supplier.trim(),
          estimatedDays: Number(estimatedDays) || 15,
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save cylinder record.');
      setModalOpen(false);
      await loadRecords();
      onChanged();
      onToast(editing ? 'Cylinder record updated.' : 'LPG cylinder saved and synced to Expenses.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to save record.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/cylinders/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete record.');
      setDeleteTarget(null);
      await loadRecords();
      onChanged();
      onToast('Cylinder record and linked expense removed.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to delete.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Month Cylinder Spend</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatINR(stats.monthSpend)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{stats.monthCount} cylinder(s) · Synced to Expenses</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Estimated Replacement</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {stats.active?.estimatedReplacementDate ?? 'No active cylinder'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.active?.supplier || 'Add a purchase to track usage'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Reminder Status</p>
          {stats.active && stats.active.daysRemaining !== null ? (
            <>
              <p
                className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                  stats.active.daysRemaining <= 3 ? 'text-red-700' : stats.active.daysRemaining <= 7 ? 'text-amber-700' : 'text-[#0F5132]'
                }`}
              >
                {stats.active.daysRemaining < 0
                  ? `${Math.abs(stats.active.daysRemaining)}d overdue`
                  : `${stats.active.daysRemaining}d left`}
              </p>
              <p className="mt-1 text-xs text-slate-500">Based on {stats.active.estimatedDays} days/cylinder</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-500">All recorded cylinders replaced.</p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Each cylinder entry automatically syncs one expense row so Monthly P&amp;L never double-counts LPG.
        </p>
        <button
          type="button"
          onClick={openAdd}
          className="flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Cylinder
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading cylinder history...</div>
        ) : records.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">No LPG cylinder purchases recorded</p>
            <p className="mt-1 text-xs text-slate-500">Track commercial gas refills, supplier rates, and replacement reminders.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Purchase Date</th>
                  <th className="px-4 py-3">Start / Replaced</th>
                  <th className="px-4 py-3 text-right">Count</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Est. Duration</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-900 whitespace-nowrap">{r.purchaseDate}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {r.startDate || r.purchaseDate} → {r.replacementDate || (r.estimatedReplacementDate ? `Est ${r.estimatedReplacementDate}` : 'In use')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.cylinderCount}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatINR(r.cost, true)}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{r.supplier || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{r.estimatedDays * r.cylinderCount} days</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => openEdit(r)} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget(r)} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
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
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editing ? 'Edit LPG Cylinder' : 'Add LPG Cylinder Purchase'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Purchase Date</label>
                  <input type="date" required value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Start Using Date</label>
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Cylinders</label>
                  <input type="number" min="1" required value={cylinderCount} onChange={(e) => setCylinderCount(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Total Cost (₹)</label>
                  <input type="number" step="0.01" min="0" required value={cost} onChange={(e) => setCost(e.target.value)} placeholder="1850" className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Est. Days Each</label>
                  <input type="number" min="1" required value={estimatedDays} onChange={(e) => setEstimatedDays(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Supplier</label>
                  <input type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="HP / Indane / Bharat Gas" className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Replacement Date (if done)</label>
                  <input type="date" value={replacementDate} onChange={(e) => setReplacementDate(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Commercial 19kg refill" className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="min-h-[42px] rounded-lg bg-[#0F5132] px-5 text-sm font-medium text-white hover:bg-[#146C43]">
                  {saving ? 'Saving...' : 'Save Cylinder'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete cylinder record?"
        description="This also removes its linked LPG Cylinder expense entry from Monthly Profit & Loss."
        confirmLabel="Delete"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
