import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatINR, formatNumber } from '../lib/format.ts';
import type { IngredientRecord, ProductRecipeOverview } from '../types/api.ts';

interface RecipesViewProps {
  onChanged: () => void;
  onGoToGroceries: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function RecipesView({ onChanged, onGoToGroceries, onToast }: RecipesViewProps) {
  const [recipes, setRecipes] = useState<ProductRecipeOverview[]>([]);
  const [ingredients, setIngredients] = useState<IngredientRecord[]>([]);
  const [selectedProdId, setSelectedProdId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [newIngId, setNewIngId] = useState('');
  const [newQty, setNewQty] = useState('');
  const [savingLine, setSavingLine] = useState(false);
  const [syncingCost, setSyncingCost] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, ingRes] = await Promise.all([
        authFetch('/api/recipes'),
        authFetch('/api/ingredients'),
      ]);
      const recData = await recRes.json();
      const ingData = await ingRes.json();
      if (!recRes.ok) throw new Error(recData.error || 'Could not load recipes.');
      if (!ingRes.ok) throw new Error(ingData.error || 'Could not load ingredients.');
      const rList = (recData.recipes ?? []) as ProductRecipeOverview[];
      const iList = (ingData.ingredients ?? []) as IngredientRecord[];
      setRecipes(rList);
      setIngredients(iList);
      setSelectedProdId((prev) => prev ?? (rList[0]?.productId ?? null));
      setNewIngId((prev) => prev || (iList[0] ? String(iList[0].id) : ''));
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load recipes.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selected = recipes.find((r) => r.productId === selectedProdId) ?? null;

  const handleAddLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !newIngId) return;
    setSavingLine(true);
    try {
      const res = await authFetch('/api/recipes', {
        method: 'POST',
        body: JSON.stringify({
          productId: selected.productId,
          ingredientId: Number(newIngId),
          qtyPerUnit: Number(newQty),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save recipe ingredient.');
      setNewQty('');
      await loadData();
      onToast('Ingredient linked to recipe.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to add recipe ingredient.', 'error');
    } finally {
      setSavingLine(false);
    }
  };

  const handleRemoveLine = async (recipeId: number) => {
    try {
      const res = await authFetch(`/api/recipes/${recipeId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not remove ingredient.');
      await loadData();
      onToast('Ingredient removed from recipe.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Could not remove ingredient.', 'error');
    }
  };

  const handleSyncCost = async () => {
    if (!selected) return;
    setSyncingCost(true);
    try {
      const res = await authFetch(`/api/recipes/${selected.productId}/apply-cost`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update product cost.');
      await loadData();
      onChanged();
      onToast(`Updated "${selected.productName}" prep cost to ${formatINR(data.newPrepCost, true)}.`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to sync prep cost.', 'error');
    } finally {
      setSyncingCost(false);
    }
  };

  if (loading) {
    return <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading recipes...</div>;
  }

  if (recipes.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-slate-800">Add active food items first</p>
        <p className="mt-1 text-xs text-slate-500">Recipes link your menu items to raw grocery ingredients.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Product Picker List */}
      <aside className="rounded-xl border border-slate-200 bg-white p-3 lg:col-span-4">
        <p className="px-2 pb-2 text-xs font-medium text-slate-500">Active Food Items</p>
        <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
          {recipes.map((r) => {
            const active = r.productId === selectedProdId;
            return (
              <button
                key={r.productId}
                type="button"
                onClick={() => setSelectedProdId(r.productId)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors ${
                  active ? 'bg-[#0F5132] text-white' : 'hover:bg-slate-50 text-slate-900'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.productName}</p>
                  <p className={`text-[11px] ${active ? 'text-emerald-100' : 'text-slate-500'}`}>
                    {r.lines.length} ingredients{r.hasShortage ? ' · Shortage' : ''}
                  </p>
                </div>
                <span className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${active ? 'text-white' : 'text-slate-700'}`}>
                  {r.lines.length > 0 ? formatINR(r.calculatedCost, true) : formatINR(r.currentPrepCost, true)}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Recipe Builder Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
        {selected && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900">{selected.productName}</h2>
                <p className="text-xs text-slate-500">
                  {selected.category} · Selling price {formatINR(selected.sellingPrice, true)} / {selected.unit} · Auto-deducts ingredients on completed sales
                </p>
              </div>
              {selected.lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleSyncCost()}
                  disabled={syncingCost}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5132] px-3.5 text-xs font-medium text-white hover:bg-[#146C43] whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingCost ? 'animate-spin' : ''}`} />
                  Apply Recipe Cost ({formatINR(selected.calculatedCost, true)})
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <p className="text-[11px] text-slate-500">Saved Prep Cost</p>
                <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatINR(selected.currentPrepCost, true)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Recipe Cost / Unit</p>
                <p className="font-mono text-base font-semibold text-[#0F5132] tabular-nums">
                  {selected.lines.length > 0 ? formatINR(selected.calculatedCost, true) : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Est. Profit / Unit</p>
                <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {formatINR(
                    selected.sellingPrice - (selected.lines.length > 0 ? selected.calculatedCost : selected.currentPrepCost),
                    true,
                  )}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Max From Stock</p>
                <p className={`font-mono text-base font-semibold tabular-nums ${selected.hasShortage ? 'text-red-700' : 'text-slate-900'}`}>
                  {selected.maxServings !== null ? `${formatNumber(selected.maxServings)} ${selected.unit}` : '—'}
                </p>
              </div>
            </div>

            {/* Ingredient lines */}
            <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Ingredient</th>
                    <th className="px-4 py-2.5 text-right">Qty / {selected.unit}</th>
                    <th className="px-4 py-2.5 text-right">Est. Cost</th>
                    <th className="px-4 py-2.5 text-right">In Stock</th>
                    <th className="px-4 py-2.5 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selected.lines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                        No recipe ingredients linked yet. Add ingredients below (e.g. Potato 0.1 kg, Flour 0.05 kg, Oil 0.02 L).
                      </td>
                    </tr>
                  ) : (
                    selected.lines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{line.ingredientName}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatNumber(line.qtyPerUnit)} {line.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                          {formatINR(line.lineCost, true)}
                        </td>
                        <td className={`px-4 py-2.5 text-right font-mono text-xs tabular-nums ${line.isShortage ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
                          {formatNumber(line.availableStock)} {line.unit}
                          {line.isShortage ? ' (Short)' : ''}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleRemoveLine(line.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-700"
                            aria-label={`Remove ${line.ingredientName}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Add Ingredient Form */}
            {ingredients.length === 0 ? (
              <div className="mt-5 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-center">
                <p className="text-xs text-slate-600">Add raw ingredients in Groceries first to build recipes.</p>
                <button
                  type="button"
                  onClick={onGoToGroceries}
                  className="mt-2 text-xs font-semibold text-[#0F5132] hover:underline"
                >
                  Open Groceries
                </button>
              </div>
            ) : (
              <form onSubmit={handleAddLine} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="mb-1 block text-xs font-medium text-slate-700">Ingredient</label>
                  <select
                    value={newIngId}
                    onChange={(e) => setNewIngId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                  >
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} (₹{i.costPerUnit.toFixed(2)}/{i.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-full sm:w-40">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Qty per 1 {selected.unit}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    placeholder="0.10"
                    className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingLine}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Add to Recipe
                </button>
              </form>
            )}
          </>
        )}
      </section>
    </div>
  );
}
