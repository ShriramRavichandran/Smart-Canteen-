import { useRef, useState } from 'react';
import { Download, ShieldAlert, Upload } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { BackupSnapshot } from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface BackupViewProps {
  onRestored: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function BackupView({ onRestored, onToast }: BackupViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [pendingSnapshot, setPendingSnapshot] = useState<BackupSnapshot | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleDownloadBackup = async () => {
    setExporting(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/backup');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not export backup.');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smart-canteen-backup-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Backup JSON downloaded safely.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Backup export failed.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupSnapshot;
      if (parsed.format !== 'smart-canteen-backup' || parsed.version !== 1) {
        throw new Error('This file is not a valid Smart Canteen v1 backup JSON.');
      }
      if (!Array.isArray(parsed.products) || !parsed.business?.name) {
        throw new Error('Backup file is missing required canteen data.');
      }
      setPendingSnapshot(parsed);
      setPendingFileName(file.name);
      setConfirmOpen(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read backup JSON file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const executeRestore = async () => {
    if (!pendingSnapshot) return;
    setConfirmOpen(false);
    setRestoring(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(pendingSnapshot),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backup restore failed.');
      onToast(
        `Restored ${data.restoredProducts} items, ${data.restoredSales} sales, and ${data.restoredExpenses} expenses.`,
        'success',
      );
      setPendingSnapshot(null);
      setPendingFileName('');
      onRestored();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Restore failed.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Manual JSON Backup &amp; Restore (Owner Only)
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Download a complete snapshot of your canteen&apos;s food items, price history, groceries, recipes, sales, LPG cylinders, and expenses. Keep a copy off-device for recovery.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">Export Backup</h3>
            <p className="mt-1 text-xs text-slate-600">
              Saves all business records into a single portable JSON file.
            </p>
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              disabled={exporting}
              className="mt-4 flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Preparing Backup...' : 'Download JSON Backup'}
            </button>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-800" />
              <h3 className="font-display text-sm font-semibold text-amber-950">Restore From File</h3>
            </div>
            <p className="mt-1 text-xs text-amber-900">
              Replaces current canteen records with the selected backup inside a single safe database transaction.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={restoring}
              className="mt-4 flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-4 text-sm font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {restoring ? 'Restoring...' : 'Select Backup JSON'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
            {errorMsg}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Restore backup and replace current data?"
        description={
          pendingSnapshot
            ? `File "${pendingFileName}" (${pendingSnapshot.exportedAt.slice(0, 10)}) contains ${pendingSnapshot.products.length} food items, ${pendingSnapshot.ingredients?.length ?? 0} ingredients, ${pendingSnapshot.sales?.length ?? 0} sales entries, and ${pendingSnapshot.expenses?.length ?? 0} expenses. Your current records for this canteen will be replaced inside one transaction. Team access accounts are preserved.`
            : 'This will replace your current canteen records.'
        }
        confirmLabel="Confirm & Restore"
        tone="danger"
        onConfirm={() => void executeRestore()}
        onCancel={() => {
          setConfirmOpen(false);
          setPendingSnapshot(null);
          setPendingFileName('');
        }}
      />
    </div>
  );
}
