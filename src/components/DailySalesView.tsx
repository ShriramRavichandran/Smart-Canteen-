import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  History,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  createClientUuid,
  formatDateTime,
  formatFullDate,
  formatINR,
  formatNumber,
  normalizeName,
  todayISO,
} from '../lib/format.ts';
import {
  cacheProductsOffline,
  loadCachedProductsOffline,
  queuePendingSale,
} from '../lib/offline-db.ts';
import type {
  ProductRecord,
  SaleEntryType,
  SaleRecord,
  SaleStatus,
  UserRole,
} from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface DailySalesViewProps {
  role: UserRole;
  onChanged: () => void;
  onQueuedOffline?: () => void;
  onGoToItems: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

interface ClosingRow {
  productId: number;
  name: string;
  category: string;
  unit: string;
  stockQty: number;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  isHistoricalInactive?: boolean;
}

export function DailySalesView({
  role,
  onChanged,
  onQueuedOffline,
  onGoToItems,
  onToast,
}: DailySalesViewProps) {
  const canOverridePrice = role === 'OWNER' || role === 'MANAGER';

  const [mode, setMode] = useState<'entry' | 'history'>('entry');
  const [saleDate, setSaleDate] = useState(todayISO());
  const [entryType, setEntryType] = useState<SaleEntryType>(
    role === 'CASHIER' ? 'CASHIER_SHIFT' : 'DAILY_CLOSING',
  );
  const [shiftLabel, setShiftLabel] = useState(role === 'CASHIER' ? 'Counter Shift' : 'Main Closing');
  const [notes, setNotes] = useState('');

  const [editingSaleId, setEditingSaleId] = useState<number | null>(null);
  const [editingOriginalStatus, setEditingOriginalStatus] = useState<SaleStatus | null>(null);
  const [clientUuid, setClientUuid] = useState(() => createClientUuid());

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [rows, setRows] = useState<ClosingRow[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [historyList, setHistoryList] = useState<SaleRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedSaleDetail, setSelectedSaleDetail] = useState<SaleRecord | null>(null);
  const [existingClosingId, setExistingClosingId] = useState<number | null>(null);

  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const buildZeroRows = useCallback((activeProducts: ProductRecord[]): ClosingRow[] => {
    return activeProducts
      .filter((p) => p.isActive)
      .map((p) => ({
        productId: p.id,
        name: p.name,
        category: p.category,
        unit: p.unit,
        stockQty: p.stockQty,
        quantity: 0,
        unitPrice: p.sellingPrice,
        unitCost: p.prepCost,
      }));
  }, []);

  const [usingOfflineCatalog, setUsingOfflineCatalog] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await loadCachedProductsOffline();
        setProducts(cached);
        setRows((prev) => (prev.length > 0 && editingSaleId ? prev : buildZeroRows(cached)));
        setUsingOfflineCatalog(true);
        return;
      }
      const res = await authFetch('/api/products?activeOnly=false');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load food items.');
      const list = (data.products ?? []) as ProductRecord[];
      setProducts(list);
      setRows((prev) => (prev.length > 0 && editingSaleId ? prev : buildZeroRows(list)));
      setUsingOfflineCatalog(false);
      void cacheProductsOffline(list);
    } catch (err: unknown) {
      try {
        const cached = await loadCachedProductsOffline();
        if (cached.length > 0) {
          setProducts(cached);
          setRows((prev) => (prev.length > 0 && editingSaleId ? prev : buildZeroRows(cached)));
          setUsingOfflineCatalog(true);
          onToast('Using offline cached menu. New entries will sync automatically.', 'success');
          return;
        }
      } catch {
        // Ignore IndexedDB error
      }
      onToast(err instanceof Error ? err.message : 'Failed to load items.', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildZeroRows, editingSaleId, onToast]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await authFetch('/api/sales');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load previous sales.');
      setHistoryList((data.sales ?? []) as SaleRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load previous sales.', 'error');
    } finally {
      setHistoryLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadProducts();
    void loadHistory();
  }, [loadProducts, loadHistory]);

  // Check if a completed daily closing already exists for selected date
  useEffect(() => {
    if (editingSaleId || entryType !== 'DAILY_CLOSING') {
      setExistingClosingId(null);
      return;
    }
    const found = historyList.find(
      (s) =>
        s.saleDate === saleDate &&
        s.entryType === 'DAILY_CLOSING' &&
        s.status === 'COMPLETED',
    );
    setExistingClosingId(found ? found.id : null);
  }, [historyList, saleDate, entryType, editingSaleId]);

  const openSaleForEdit = async (saleId: number) => {
    try {
      const res = await authFetch(`/api/sales/${saleId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load sales entry.');
      const sale = data.sale as SaleRecord;

      const saleItemMap = new Map((sale.items ?? []).map((i) => [i.productId, i]));
      const activeRows: ClosingRow[] = products
        .filter((p) => p.isActive || saleItemMap.has(p.id))
        .map((p) => {
          const hist = saleItemMap.get(p.id);
          return {
            productId: p.id,
            name: hist ? hist.productNameSnapshot : p.name,
            category: hist ? hist.categorySnapshot : p.category,
            unit: p.unit,
            stockQty: p.stockQty,
            quantity: hist ? hist.quantity : 0,
            unitPrice: hist ? hist.unitPrice : p.sellingPrice,
            unitCost: hist ? hist.unitCost : p.prepCost,
            isHistoricalInactive: !p.isActive,
          };
        });

      // Include any product snapshot missing from current product list
      for (const item of sale.items ?? []) {
        if (!activeRows.some((r) => r.productId === item.productId)) {
          activeRows.push({
            productId: item.productId,
            name: item.productNameSnapshot,
            category: item.categorySnapshot,
            unit: 'pcs',
            stockQty: 0,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            unitCost: item.unitCost,
            isHistoricalInactive: true,
          });
        }
      }

      setEditingSaleId(sale.id);
      setEditingOriginalStatus(sale.status);
      setSaleDate(sale.saleDate);
      setEntryType(sale.entryType);
      setShiftLabel(sale.shiftLabel);
      setNotes(sale.notes);
      setRows(activeRows);
      setSelectedSaleDetail(null);
      setMode('entry');
      onToast(`Loaded ${sale.saleDate} record for editing (historical prices preserved).`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not open sale record.', 'error');
    }
  };

  const viewSaleDetail = async (saleId: number) => {
    try {
      const res = await authFetch(`/api/sales/${saleId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load sale details.');
      setSelectedSaleDetail(data.sale as SaleRecord);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not load sale details.', 'error');
    }
  };

  const resetToNewEntry = () => {
    setEditingSaleId(null);
    setEditingOriginalStatus(null);
    setClientUuid(createClientUuid());
    setNotes('');
    setShiftLabel(entryType === 'DAILY_CLOSING' ? 'Main Closing' : 'Counter Shift');
    setRows(buildZeroRows(products));
    setSearchFilter('');
  };

  const updateRowQty = (productId: number, rawQty: number) => {
    const qty = Number.isFinite(rawQty) ? Math.max(0, Math.round(rawQty * 100) / 100) : 0;
    setRows((prev) => prev.map((r) => (r.productId === productId ? { ...r, quantity: qty } : r)));
  };

  const updateRowPrice = (productId: number, rawPrice: number) => {
    const price = Number.isFinite(rawPrice) ? Math.max(0, Math.round(rawPrice * 100) / 100) : 0;
    setRows((prev) => prev.map((r) => (r.productId === productId ? { ...r, unitPrice: price } : r)));
  };

  const visibleRows = useMemo(() => {
    const q = normalizeName(searchFilter);
    if (!q) return rows;
    return rows.filter(
      (r) => normalizeName(r.name).includes(q) || normalizeName(r.category).includes(q),
    );
  }, [rows, searchFilter]);

  const totals = useMemo(() => {
    let totalQty = 0;
    let totalRevenue = 0;
    let totalCost = 0;
    for (const r of rows) {
      if (r.quantity > 0) {
        totalQty += r.quantity;
        totalRevenue += r.quantity * r.unitPrice;
        totalCost += r.quantity * r.unitCost;
      }
    }
    return {
      totalQty: Math.round(totalQty * 100) / 100,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      totalProfit: Math.round((totalRevenue - totalCost) * 100) / 100,
    };
  }, [rows]);

  const handleSubmit = async (status: SaleStatus) => {
    if (status === 'COMPLETED' && totals.totalQty <= 0) {
      onToast('Enter a sold quantity for at least one item before saving.', 'error');
      return;
    }

    const activeItems = rows.filter((r) => r.quantity > 0);
    const items = activeItems.map((r) => ({
      productId: r.productId,
      quantity: r.quantity,
      ...(canOverridePrice ? { unitPrice: r.unitPrice } : {}),
    }));

    const queueOfflineFallback = async () => {
      await queuePendingSale({
        clientUuid,
        saleDate,
        entryType,
        status,
        shiftLabel,
        notes,
        items: activeItems.map((r) => ({
          productId: r.productId,
          productNameSnapshot: r.name,
          quantity: r.quantity,
          ...(canOverridePrice ? { unitPrice: r.unitPrice } : {}),
          unitCost: r.unitCost,
        })),
        totalQty: totals.totalQty,
        totalRevenue: totals.totalRevenue,
        totalCost: totals.totalCost,
        totalProfit: totals.totalProfit,
      });
      onToast('Saved offline — queued for automatic sync when internet returns.', 'success');
      resetToNewEntry();
      onQueuedOffline?.();
    };

    setSaving(true);
    try {
      if (!editingSaleId && typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueOfflineFallback();
        return;
      }

      const endpoint = editingSaleId ? `/api/sales/${editingSaleId}` : '/api/sales';
      const method = editingSaleId ? 'PUT' : 'POST';
      const body = editingSaleId
        ? { saleDate, entryType, status, shiftLabel, notes, items }
        : { clientUuid, saleDate, entryType, status, shiftLabel, notes, items };

      let res: Response;
      try {
        res = await authFetch(endpoint, { method, body: JSON.stringify(body) });
      } catch (networkErr) {
        if (!editingSaleId) {
          await queueOfflineFallback();
          return;
        }
        throw networkErr;
      }

      const data = await res.json();

      if (res.status === 409 && data.existingSaleId) {
        setExistingClosingId(Number(data.existingSaleId));
        onToast(data.error || 'Daily closing already exists for this date.', 'error');
        return;
      }

      if (!res.ok) throw new Error(data.error || 'Could not save daily sales.');

      onToast(
        status === 'DRAFT'
          ? `Saved draft for ${saleDate}.`
          : editingSaleId
            ? `Updated sales record for ${saleDate}.`
            : `Daily sales saved (${formatINR(totals.totalRevenue)} revenue).`,
        'success',
      );

      resetToNewEntry();
      await loadHistory();
      await loadProducts();
      onChanged();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to save sales.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'history') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedSaleDetail(null);
              setMode('entry');
            }}
            className="flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Closing Entry
          </button>
          <span className="text-xs text-slate-500">
            Showing latest {historyList.length} sales records
          </span>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {historyLoading ? (
            <div className="p-6 text-sm text-slate-500">Loading sales history...</div>
          ) : historyList.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">No sales entries saved yet</p>
              <p className="mt-1 text-xs text-slate-500">Save your first daily closing to see history here.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Entry</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">Est. Profit</th>
                    <th className="px-4 py-3">Recorded By</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyList.map((sale) => (
                    <tr key={sale.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {sale.saleDate}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {sale.shiftLabel}
                        <span className="block text-[11px] text-slate-400">
                          {sale.entryType === 'DAILY_CLOSING' ? 'Daily Closing' : 'Cashier Shift'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        {sale.status === 'COMPLETED' ? (
                          <span className="text-[#166534]">Completed</span>
                        ) : (
                          <span className="text-amber-700">Draft</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatNumber(sale.totalQty)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatINR(sale.totalRevenue, true)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0F5132]">
                        {formatINR(sale.totalProfit, true)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 max-w-[160px] truncate">
                        {sale.recordedByEmail}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void viewSaleDetail(sale.id)}
                            className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => void openSaleForEdit(sale.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#0F5132] hover:bg-emerald-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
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

        {/* Historical Snapshot Drawer/Modal */}
        {selectedSaleDetail && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    {formatFullDate(selectedSaleDetail.saleDate)} · {selectedSaleDetail.shiftLabel}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {selectedSaleDetail.status} · Recorded by {selectedSaleDetail.recordedByEmail} · Updated {formatDateTime(selectedSaleDetail.updatedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSaleDetail(null)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>

              {selectedSaleDetail.notes && (
                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  {selectedSaleDetail.notes}
                </p>
              )}

              <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Food Item</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Saved Price</th>
                      <th className="px-3 py-2 text-right">Saved Cost</th>
                      <th className="px-3 py-2 text-right">Line Total</th>
                      <th className="px-3 py-2 text-right">Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(selectedSaleDetail.items ?? []).map((item) => (
                      <tr key={item.id ?? item.productId}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {item.productNameSnapshot}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumber(item.quantity)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatINR(item.unitPrice, true)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                          {formatINR(item.unitCost, true)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-medium tabular-nums">
                          {formatINR(item.lineRevenue, true)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#0F5132]">
                          {formatINR(item.lineProfit, true)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 text-sm">
                <div className="flex flex-wrap gap-5 font-mono text-xs tabular-nums">
                  <span>Qty: <strong className="text-slate-900">{formatNumber(selectedSaleDetail.totalQty)}</strong></span>
                  <span>Revenue: <strong className="text-slate-900">{formatINR(selectedSaleDetail.totalRevenue, true)}</strong></span>
                  <span>Cost: <strong className="text-slate-700">{formatINR(selectedSaleDetail.totalCost, true)}</strong></span>
                  <span>Profit: <strong className="text-[#0F5132]">{formatINR(selectedSaleDetail.totalProfit, true)}</strong></span>
                </div>
                <button
                  type="button"
                  onClick={() => void openSaleForEdit(selectedSaleDetail.id)}
                  className="min-h-[38px] rounded-lg bg-[#0F5132] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#146C43]"
                >
                  Edit This Record
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Date & Entry Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Sale Date</label>
              <input
                type="date"
                value={saleDate}
                max={todayISO()}
                onChange={(e) => setSaleDate(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Entry Type</label>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 min-h-[44px]">
                <button
                  type="button"
                  onClick={() => {
                    setEntryType('DAILY_CLOSING');
                    if (!editingSaleId) setShiftLabel('Main Closing');
                  }}
                  className={`rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    entryType === 'DAILY_CLOSING'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Daily Closing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEntryType('CASHIER_SHIFT');
                    if (!editingSaleId) setShiftLabel('Cashier Shift');
                  }}
                  className={`rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    entryType === 'CASHIER_SHIFT'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cashier Shift
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Shift / Label</label>
              <input
                type="text"
                value={shiftLabel}
                onChange={(e) => setShiftLabel(e.target.value)}
                placeholder="Main Closing, Morning..."
                className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void loadHistory();
              setMode('history');
            }}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <History className="h-4 w-4" />
            View Previous Records ({historyList.length})
          </button>
        </div>

        {/* Editing Banner */}
        {editingSaleId && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <span>
              Editing record #{editingSaleId} ({saleDate} · {editingOriginalStatus}). Historical selling and cost prices are preserved.
            </span>
            <button
              type="button"
              onClick={resetToNewEntry}
              className="font-semibold underline hover:text-amber-950 whitespace-nowrap"
            >
              Cancel Edit
            </button>
          </div>
        )}

        {/* Duplicate Closing Guard Banner */}
        {!editingSaleId && existingClosingId && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <span>
              A completed Daily Closing already exists for {saleDate}. To avoid duplicates, edit that record or switch to Cashier Shift.
            </span>
            <button
              type="button"
              onClick={() => void openSaleForEdit(existingClosingId)}
              className="rounded-md bg-amber-800 px-3 py-1.5 font-medium text-white hover:bg-amber-900 whitespace-nowrap"
            >
              Open Existing Closing
            </button>
          </div>
        )}
        {/* Offline Catalog Banner */}
        {usingOfflineCatalog && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Offline mode active: showing your last cached food menu. Sales you save now will queue safely on this device and sync automatically when internet returns.
          </div>
        )}
      </div>

      {/* Filter within closing sheet */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Quick filter items in sheet..."
            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm focus:border-[#0F5132] focus:outline-none"
          />
        </div>
        <p className="text-xs text-slate-500">
          Fill sold quantities below — row totals and profit calculate automatically.
        </p>
      </div>

      {/* Main Closing Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading active food items...</div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">No active food items configured</p>
            <p className="mt-1 text-xs text-slate-500">
              Add your food items first so Daily Sales can load them automatically.
            </p>
            <button
              type="button"
              onClick={onGoToItems}
              className="mt-4 min-h-[42px] rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#146C43]"
            >
              Go to Food Items
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Item Name</th>
                  <th className="px-4 py-3 text-center">Quantity Sold</th>
                  <th className="px-4 py-3 text-right">Unit Price</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((row) => {
                  const rowTotal = Math.round(row.quantity * row.unitPrice * 100) / 100;
                  const rowProfit = Math.round(row.quantity * (row.unitPrice - row.unitCost) * 100) / 100;
                  const hasQty = row.quantity > 0;
                  return (
                    <tr
                      key={row.productId}
                      className={`transition-colors ${hasQty ? 'bg-emerald-50/40' : 'hover:bg-slate-50/60'}`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {row.name}
                          {row.isHistoricalInactive && (
                            <span className="ml-2 text-[11px] font-normal text-slate-500">
                              (Inactive)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.category} · Cost {formatINR(row.unitCost, true)} · Stock {formatNumber(row.stockQty)} {row.unit}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="mx-auto flex w-fit items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateRowQty(row.productId, row.quantity - 1)}
                            disabled={row.quantity <= 0}
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40"
                            aria-label={`Decrease quantity for ${row.name}`}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            value={row.quantity === 0 ? '' : row.quantity}
                            placeholder="0"
                            onChange={(e) => {
                              const val = e.target.value === '' ? 0 : Number(e.target.value);
                              updateRowQty(row.productId, val);
                            }}
                            className="h-10 w-16 rounded-lg border border-slate-200 bg-white text-center font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15 sm:w-20"
                            aria-label={`Quantity sold for ${row.name}`}
                          />
                          <button
                            type="button"
                            onClick={() => updateRowQty(row.productId, row.quantity + 1)}
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100"
                            aria-label={`Increase quantity for ${row.name}`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canOverridePrice ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <span className="font-mono text-xs text-slate-400">₹</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={row.unitPrice}
                              onChange={(e) => updateRowPrice(row.productId, Number(e.target.value))}
                              className="h-9 w-20 rounded-md border border-slate-200 bg-white px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F5132] focus:outline-none"
                              aria-label={`Unit price for ${row.name}`}
                            />
                          </div>
                        ) : (
                          <span className="font-mono text-sm text-slate-800 tabular-nums">
                            {formatINR(row.unitPrice, true)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className={`font-mono text-sm font-semibold tabular-nums ${hasQty ? 'text-slate-900' : 'text-slate-400'}`}>
                          {formatINR(rowTotal, true)}
                        </div>
                        {hasQty && (
                          <div className="font-mono text-[11px] text-[#0F5132] tabular-nums">
                            +{formatINR(rowProfit, true)} profit
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Optional notes */}
      {rows.length > 0 && (
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Notes (Optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Rainy evening, extra tea batch prepared"
            className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
          />
        </div>
      )}

      {/* Totals Summary & Action Bar */}
      {rows.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="grid grid-cols-2 gap-4 border-b border-slate-100 pb-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Total Qty Sold</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {formatNumber(totals.totalQty)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total Revenue</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {formatINR(totals.totalRevenue, true)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. Cost</p>
              <p className="mt-1 font-mono text-xl font-semibold text-slate-700 tabular-nums">
                {formatINR(totals.totalCost, true)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. Profit</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#0F5132] tabular-nums">
                {formatINR(totals.totalProfit, true)}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => setClearConfirmOpen(true)}
              disabled={saving}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" />
              Clear Quantities
            </button>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleSubmit('DRAFT')}
                disabled={saving}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Save as Draft
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit('COMPLETED')}
                disabled={saving || (Boolean(existingClosingId) && !editingSaleId)}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#146C43] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving
                  ? 'Saving...'
                  : editingSaleId
                    ? 'Update Sales Record'
                    : 'Save Daily Sales'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={clearConfirmOpen}
        title="Clear all entered quantities?"
        description="This resets every item quantity in the current closing sheet back to zero. Saved records are not affected."
        confirmLabel="Clear Sheet"
        tone="danger"
        onConfirm={() => {
          setRows((prev) => prev.map((r) => ({ ...r, quantity: 0 })));
          setNotes('');
          setClearConfirmOpen(false);
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  );
}
