import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateTime, formatINR, formatNumber, startOfMonthISO, todayISO } from '../lib/format.ts';
import {
  INGREDIENT_UNITS,
  type GroceryPurchaseRecord,
  type IngredientRecord,
  type IngredientUnit,
  type StockMovementRecord,
} from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface GroceriesViewProps {
  onChanged: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function GroceriesView({ onChanged, onToast }: GroceriesViewProps) {
  const [tab, setTab] = useState<'purchases' | 'inventory'>('purchases');
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [purchases, setPurchases] = useState<GroceryPurchaseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Purchase modal
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<GroceryPurchaseRecord | null>(null);
  const [useNewIng, setUseNewIng] = useState(false);
  const [pIngId, setPIngId] = useState('');
  const [pNewName, setPNewName] = useState('');
  const [pUnit, setPUnit] = useState<IngredientUnit>('kg');
  const [pQty, setPQty] = useState('');
  const [pTotalCost, setPTotalCost] = useState('');
  const [pDate, setPDate] = useState(todayISO());
  const [pSupplier, setPSupplier] = useState('');
  const [pExpiry, setPExpiry] = useState('');
  const [pMinStock, setPMinStock] = useState('2');
  const [pNotes, setPNotes] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Stock adjustment modal
  const [adjustTarget, setAdjustTarget] = useState<IngredientRecord | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  // Edit ingredient modal
  const [editIngTarget, setEditIngTarget] = useState<IngredientRecord | null>(null);
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState<IngredientUnit>('kg');
  const [ingCost, setIngCost] = useState('');
  const [ingMin, setIngMin] = useState('');
  const [ingSupplier, setIngSupplier] = useState('');
  const [ingExpiry, setIngExpiry] = useState('');
  const [savingIng, setSavingIng] = useState(false);

  // Movements modal
  const [movementsTarget, setMovementsTarget] = useState<IngredientRecord | null>(null);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<GroceryPurchaseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ingRes, purRes] = await Promise.all([
        authFetch('/api/ingredients'),
        authFetch('/api/purchases'),
      ]);
      const ingData = await ingRes.json();
      const purData = await purRes.json();
      if (!ingRes.ok) throw new Error(ingData.error || 'Could not load ingredients.');
      if (!purRes.ok) throw new Error(purData.error || 'Could not load purchases.');
      setIngredients((ingData.ingredients ?? []) as IngredientRecord[]);
      setPurchases((purData.purchases ?? []) as GroceryPurchaseRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load grocery records.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const monthStart = startOfMonthISO();
  const stats = useMemo(() => {
    const monthSpend = purchases
      .filter((p) => p.purchaseDate >= monthStart)
      .reduce((s, p) => s + p.totalCost, 0);
    const invValue = ingredients.reduce((s, i) => s + i.inventoryValue, 0);
    const lowCount = ingredients.filter((i) => i.isLowStock).length;
    const expiringCount = ingredients.filter((i) => i.isExpiringSoon).length;
    return { monthSpend, invValue, lowCount, expiringCount };
  }, [purchases, ingredients, monthStart]);

  const openNewPurchase = () => {
    setEditingPurchase(null);
    const hasExisting = ingredients.length > 0;
    setUseNewIng(!hasExisting);
    setPIngId(hasExisting ? String(ingredients[0].id) : '');
    setPNewName('');
    setPUnit(hasExisting ? ingredients[0].unit : 'kg');
    setPQty('');
    setPTotalCost('');
    setPDate(todayISO());
    setPSupplier('');
    setPExpiry('');
    setPMinStock('2');
    setPNotes('');
    setPurchaseModalOpen(true);
  };

  const openEditPurchase = (p: GroceryPurchaseRecord) => {
    setEditingPurchase(p);
    setUseNewIng(false);
    setPIngId(String(p.ingredientId));
    setPUnit(p.unit as IngredientUnit);
    setPQty(String(p.quantity));
    setPTotalCost(String(p.totalCost));
    setPDate(p.purchaseDate);
    setPSupplier(p.supplier);
    setPExpiry(p.expiryDate ?? '');
    setPNotes(p.notes);
    setPurchaseModalOpen(true);
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPurchase(true);
    try {
      const qty = Number(pQty);
      const totalCost = Number(pTotalCost);
      const res = editingPurchase
        ? await authFetch(`/api/purchases/${editingPurchase.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              quantity: qty,
              totalCost,
              purchaseDate: pDate,
              supplier: pSupplier.trim(),
              expiryDate: pExpiry || null,
              notes: pNotes.trim(),
            }),
          })
        : await authFetch('/api/purchases', {
            method: 'POST',
            body: JSON.stringify({
              ingredientId: useNewIng ? null : Number(pIngId),
              newIngredientName: useNewIng ? pNewName.trim() : undefined,
              unit: pUnit,
              quantity: qty,
              totalCost,
              purchaseDate: pDate,
              supplier: pSupplier.trim(),
              expiryDate: pExpiry || null,
              minStock: Number(pMinStock) || 0,
              notes: pNotes.trim(),
            }),
          });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save purchase.');
      setPurchaseModalOpen(false);
      await loadAll();
      onChanged();
      onToast(editingPurchase ? 'Purchase updated.' : 'Grocery purchase saved and stock updated.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to save purchase.', 'error');
    } finally {
      setSavingPurchase(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/purchases/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete purchase.');
      setDeleteTarget(null);
      await loadAll();
      onChanged();
      onToast('Purchase deleted and stock reversed.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not delete purchase.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setSavingAdjust(true);
    try {
      const res = await authFetch(`/api/ingredients/${adjustTarget.id}/adjust`, {
        method: 'POST',
        body: JSON.stringify({ qtyDelta: Number(adjustDelta), note: adjustNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to adjust stock.');
      setAdjustTarget(null);
      await loadAll();
      onChanged();
      onToast(`Stock updated for "${adjustTarget.name}".`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to adjust stock.', 'error');
    } finally {
      setSavingAdjust(false);
    }
  };

  const handleSaveIng = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editIngTarget) return;
    setSavingIng(true);
    try {
      const res = await authFetch(`/api/ingredients/${editIngTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: ingName.trim(),
          unit: ingUnit,
          costPerUnit: Number(ingCost),
          minStock: Number(ingMin),
          supplier: ingSupplier.trim(),
          expiryDate: ingExpiry || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update ingredient.');
      setEditIngTarget(null);
      await loadAll();
      onChanged();
      onToast(`Updated "${ingName.trim()}".`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to update ingredient.', 'error');
    } finally {
      setSavingIng(false);
    }
  };

  const openMovements = async (ing: IngredientRecord) => {
    setMovementsTarget(ing);
    setMovements([]);
    setMovementsLoading(true);
    try {
      const res = await authFetch(`/api/stock-movements?ingredientId=${ing.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load movements.');
      setMovements((data.movements ?? []) as StockMovementRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load stock log.', 'error');
    } finally {
      setMovementsLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Month Grocery Spend</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {formatINR(stats.monthSpend)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Cash outflow (separate from COGS)</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Inventory Asset Value</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#0F5132] tabular-nums">
            {formatINR(stats.invValue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{ingredients.length} raw ingredients</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Shortage Alerts</p>
          <p className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${stats.lowCount > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {stats.lowCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">At or below minimum stock</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Expiring Within 14 Days</p>
          <p className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${stats.expiringCount > 0 ? 'text-red-700' : 'text-slate-900'}`}>
            {stats.expiringCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Check expiry dates</p>
        </div>
      </div>

      {/* Tabs + Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('purchases')}
            className={`min-h-[36px] rounded-md px-3.5 text-xs font-medium whitespace-nowrap ${
              tab === 'purchases' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Purchase Log ({purchases.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className={`min-h-[36px] rounded-md px-3.5 text-xs font-medium whitespace-nowrap ${
              tab === 'inventory' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Ingredient Inventory ({ingredients.length})
          </button>
        </div>

        <button
          type="button"
          onClick={openNewPurchase}
          className="flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#146C43] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Record Purchase
        </button>
      </div>

      {/* Content */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading grocery records...</div>
        ) : tab === 'purchases' ? (
          purchases.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">No grocery purchases logged yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Record potato, wheat flour, oil, sugar, tea powder, milk, or masala purchases to track stock and costs.
              </p>
              <button
                type="button"
                onClick={openNewPurchase}
                className="mt-4 min-h-[42px] rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43]"
              >
                Add First Purchase
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Ingredient</th>
                    <th className="px-4 py-3 text-right">Quantity</th>
                    <th className="px-4 py-3 text-right">Unit Cost</th>
                    <th className="px-4 py-3 text-right">Total Cost</th>
                    <th className="px-4 py-3">Supplier / Expiry</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {p.purchaseDate}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {p.ingredientNameSnapshot}
                        {p.notes && <span className="block text-[11px] font-normal text-slate-500">{p.notes}</span>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatNumber(p.quantity)} {p.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        ₹{p.unitCost.toFixed(2)}/{p.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatINR(p.totalCost, true)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {p.supplier || '—'}
                        {p.expiryDate && <span className="block text-slate-400">Exp: {p.expiryDate}</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditPurchase(p)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            aria-label="Edit purchase"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700"
                            aria-label="Delete purchase"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : ingredients.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            Ingredients are added automatically when you record a grocery purchase.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Ingredient</th>
                  <th className="px-4 py-3 text-right">Remaining Stock</th>
                  <th className="px-4 py-3 text-right">Avg Cost / Unit</th>
                  <th className="px-4 py-3 text-right">Stock Value</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ingredients.map((ing) => (
                  <tr key={ing.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{ing.name}</div>
                      <div className="text-xs text-slate-500">
                        {ing.supplier || 'No supplier'}
                        {ing.expiryDate ? ` · Exp ${ing.expiryDate}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatNumber(ing.stockQty)} {ing.unit}
                      <span className="block text-[11px] font-normal text-slate-400">
                        Min {formatNumber(ing.minStock)} {ing.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      ₹{ing.costPerUnit.toFixed(ing.costPerUnit < 1 ? 3 : 2)}/{ing.unit}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatINR(ing.inventoryValue, true)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      {ing.isExpiringSoon ? (
                        <span className="text-red-700">Expiring soon</span>
                      ) : ing.isLowStock ? (
                        <span className="text-amber-700">Shortage alert</span>
                      ) : (
                        <span className="text-[#166534]">In stock</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void openMovements(ing)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                          title="Movement history"
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(ing);
                            setAdjustDelta('');
                            setAdjustNote('');
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#0F5132]"
                          title="Adjust stock"
                        >
                          <SlidersHorizontal className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditIngTarget(ing);
                            setIngName(ing.name);
                            setIngUnit(ing.unit);
                            setIngCost(String(ing.costPerUnit));
                            setIngMin(String(ing.minStock));
                            setIngSupplier(ing.supplier);
                            setIngExpiry(ing.expiryDate ?? '');
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                          title="Edit ingredient"
                        >
                          <Pencil className="h-4 w-4" />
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

      {/* Add / Edit Purchase Modal */}
      {purchaseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4" role="dialog" aria-modal="true">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-6 shadow-xl sm:rounded-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editingPurchase ? 'Edit Grocery Purchase' : 'Record Grocery Purchase'}
              </h3>
              <button type="button" onClick={() => setPurchaseModalOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePurchase} className="mt-5 space-y-4">
              {!editingPurchase && (
                <>
                  {ingredients.length > 0 && (
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                      <button
                        type="button"
                        onClick={() => setUseNewIng(false)}
                        className={`min-h-[36px] rounded-md text-xs font-medium ${!useNewIng ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
                      >
                        Existing Ingredient
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseNewIng(true)}
                        className={`min-h-[36px] rounded-md text-xs font-medium ${useNewIng ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
                      >
                        New Ingredient
                      </button>
                    </div>
                  )}

                  {useNewIng ? (
                    <div className="grid grid-cols-3 gap-3">
                      <div className="col-span-2">
                        <label className="mb-1 block text-xs font-medium text-slate-700">Grocery Name</label>
                        <input
                          type="text"
                          required
                          value={pNewName}
                          onChange={(e) => setPNewName(e.target.value)}
                          placeholder="e.g. Potato, Cooking Oil, Sugar"
                          className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Base Unit</label>
                        <select
                          value={pUnit}
                          onChange={(e) => setPUnit(e.target.value as IngredientUnit)}
                          className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-[#0F5132] focus:outline-none"
                        >
                          {INGREDIENT_UNITS.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">Ingredient</label>
                      <select
                        value={pIngId}
                        onChange={(e) => {
                          setPIngId(e.target.value);
                          const matched = ingredients.find((i) => String(i.id) === e.target.value);
                          if (matched) setPUnit(matched.unit);
                        }}
                        className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                      >
                        {ingredients.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name} ({i.unit}) — Stock: {formatNumber(i.stockQty)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Quantity ({pUnit})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={pQty}
                    onChange={(e) => setPQty(e.target.value)}
                    placeholder={pUnit === 'g' || pUnit === 'ml' ? '5000' : '10'}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Total Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={pTotalCost}
                    onChange={(e) => setPTotalCost(e.target.value)}
                    placeholder="450"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Purchase Date</label>
                  <input
                    type="date"
                    required
                    value={pDate}
                    max={todayISO()}
                    onChange={(e) => setPDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Expiry Date (Optional)</label>
                  <input
                    type="date"
                    value={pExpiry}
                    onChange={(e) => setPExpiry(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Supplier</label>
                  <input
                    type="text"
                    value={pSupplier}
                    onChange={(e) => setPSupplier(e.target.value)}
                    placeholder="Wholesale store"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                {!editingPurchase && useNewIng && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Min Stock Alert ({pUnit})</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={pMinStock}
                      onChange={(e) => setPMinStock(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes (Optional)</label>
                <input
                  type="text"
                  value={pNotes}
                  onChange={(e) => setPNotes(e.target.value)}
                  placeholder="Bill number or quality note"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setPurchaseModalOpen(false)} className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700">
                  Cancel
                </button>
                <button type="submit" disabled={savingPurchase} className="min-h-[42px] rounded-lg bg-[#0F5132] px-5 text-sm font-medium text-white hover:bg-[#146C43] disabled:opacity-60">
                  {savingPurchase ? 'Saving...' : 'Save Purchase'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Stock Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-slate-900">Adjust Stock: {adjustTarget.name}</h3>
            <p className="mt-1 text-xs text-slate-500">
              Current remaining: {formatNumber(adjustTarget.stockQty)} {adjustTarget.unit}. Enter positive to add or negative to deduct wastage.
            </p>
            <form onSubmit={handleAdjustStock} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Quantity Change ({adjustTarget.unit})</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  placeholder="-2 or +5"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Reason</label>
                <input
                  type="text"
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="Spoilage, recount, kitchen prep"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setAdjustTarget(null)} className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={savingAdjust} className="min-h-[42px] rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43]">
                  {savingAdjust ? 'Saving...' : 'Update Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Ingredient Modal */}
      {editIngTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-slate-900">Edit Ingredient</h3>
            <form onSubmit={handleSaveIng} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700">Name</label>
                  <input type="text" required value={ingName} onChange={(e) => setIngName(e.target.value)} className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Unit</label>
                  <select value={ingUnit} onChange={(e) => setIngUnit(e.target.value as IngredientUnit)} className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-2 text-sm">
                    {INGREDIENT_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Cost per {ingUnit} (₹)</label>
                  <input type="number" step="0.0001" min="0" required value={ingCost} onChange={(e) => setIngCost(e.target.value)} className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Min Stock ({ingUnit})</label>
                  <input type="number" step="0.01" min="0" required value={ingMin} onChange={(e) => setIngMin(e.target.value)} className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Supplier</label>
                  <input type="text" value={ingSupplier} onChange={(e) => setIngSupplier(e.target.value)} className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Expiry Date</label>
                  <input type="date" value={ingExpiry} onChange={(e) => setIngExpiry(e.target.value)} className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm" />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setEditIngTarget(null)} className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={savingIng} className="min-h-[40px] rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43]">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Movement Log Modal */}
      {movementsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true">
          <div className="max-h-[82vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Stock History: {movementsTarget.name}</h3>
                <p className="text-xs text-slate-500">Current: {formatNumber(movementsTarget.stockQty)} {movementsTarget.unit}</p>
              </div>
              <button type="button" onClick={() => setMovementsTarget(null)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {movementsLoading ? (
                <p className="py-4 text-sm text-slate-500">Loading movements...</p>
              ) : movements.length === 0 ? (
                <p className="py-4 text-sm text-slate-500">No stock movements yet.</p>
              ) : (
                movements.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div>
                      <p className="font-medium text-slate-900">{m.movementType.replace(/_/g, ' ')}</p>
                      <p className="text-slate-500">{m.note} · {formatDateTime(m.createdAt)}</p>
                    </div>
                    <span className={`font-mono font-semibold tabular-nums ${m.qtyDelta >= 0 ? 'text-[#166534]' : 'text-red-700'}`}>
                      {m.qtyDelta > 0 ? '+' : ''}{formatNumber(m.qtyDelta)} {m.unit}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete grocery purchase?"
        description={`Removing this purchase of "${deleteTarget?.ingredientNameSnapshot ?? ''}" will also deduct ${deleteTarget?.quantity ?? 0} ${deleteTarget?.unit ?? ''} back from remaining stock.`}
        confirmLabel="Delete Purchase"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
