import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  IndianRupee,
  Pencil,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  formatDateTime,
  formatINR,
  formatNumber,
  isSimilarName,
  normalizeName,
} from '../lib/format.ts';
import {
  PRODUCT_CATEGORIES,
  type PriceHistoryRecord,
  type ProductCategory,
  type ProductRecord,
  type UserRole,
} from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface FoodItemsViewProps {
  role: UserRole;
  lowStockDefault: number;
  onChanged: () => void;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

interface ItemFormState {
  id: number | null;
  name: string;
  category: ProductCategory;
  prepCost: string;
  sellingPrice: string;
  stockQty: string;
  minStock: string;
  supplier: string;
  unit: string;
  priceReason: string;
}

const emptyForm = (defaultName = '', lowStockDefault = 10): ItemFormState => ({
  id: null,
  name: defaultName,
  category: 'Snacks',
  prepCost: '',
  sellingPrice: '',
  stockQty: '20',
  minStock: String(lowStockDefault),
  supplier: '',
  unit: 'pcs',
  priceReason: '',
});

export function FoodItemsView({
  role,
  lowStockDefault,
  onChanged,
  onToast,
}: FoodItemsViewProps) {
  const canManage = role === 'OWNER' || role === 'MANAGER';

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ProductCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | 'inactive'>('active');

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [form, setForm] = useState<ItemFormState>(() => emptyForm('', lowStockDefault));
  const [savingItem, setSavingItem] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [priceModalItem, setPriceModalItem] = useState<ProductRecord | null>(null);
  const [pricePrep, setPricePrep] = useState('');
  const [priceSell, setPriceSell] = useState('');
  const [priceReason, setPriceReason] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);

  const [historyItem, setHistoryItem] = useState<ProductRecord | null>(null);
  const [historyRows, setHistoryRows] = useState<PriceHistoryRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<ProductRecord | null>(null);
  const [toggling, setToggling] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/products');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load food items.');
      setProducts((data.products ?? []) as ProductRecord[]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load food items.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Instant autocomplete matches
  const autocompleteMatches = useMemo(() => {
    const q = normalizeName(query);
    if (!q) {
      return [...products]
        .filter((p) => p.isActive)
        .sort((a, b) => b.totalSoldQty - a.totalSoldQty)
        .slice(0, 6);
    }
    return products
      .filter((p) => normalizeName(p.name).includes(q) || normalizeName(p.category).includes(q))
      .sort((a, b) => {
        const aStarts = normalizeName(a.name).startsWith(q) ? 0 : 1;
        const bStarts = normalizeName(b.name).startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return b.totalSoldQty - a.totalSoldQty;
      })
      .slice(0, 8);
  }, [products, query]);

  const similarWarningItems = useMemo(() => {
    const q = normalizeName(form.name);
    if (q.length < 3) return [];
    return products.filter((p) => p.id !== form.id && isSimilarName(p.name, form.name)).slice(0, 3);
  }, [products, form.name, form.id]);

  const exactMatchExists = useMemo(() => {
    const q = normalizeName(query);
    if (!q) return true;
    return products.some((p) => normalizeName(p.name) === q);
  }, [products, query]);

  const filteredProducts = useMemo(() => {
    const q = normalizeName(query);
    return products.filter((p) => {
      if (statusFilter === 'active' && !p.isActive) return false;
      if (statusFilter === 'inactive' && p.isActive) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (q && !normalizeName(p.name).includes(q) && !normalizeName(p.supplier).includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, query, categoryFilter, statusFilter]);

  const openAddModal = (prefillName = '') => {
    setForm(emptyForm(prefillName.trim(), lowStockDefault));
    setFormError(null);
    setItemModalOpen(true);
    setSearchFocused(false);
  };

  const openEditModal = (item: ProductRecord) => {
    setForm({
      id: item.id,
      name: item.name,
      category: item.category,
      prepCost: String(item.prepCost),
      sellingPrice: String(item.sellingPrice),
      stockQty: String(item.stockQty),
      minStock: String(item.minStock),
      supplier: item.supplier,
      unit: item.unit,
      priceReason: '',
    });
    setFormError(null);
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const prepCost = Number(form.prepCost);
    const sellingPrice = Number(form.sellingPrice);
    const stockQty = Number(form.stockQty);
    const minStock = Number(form.minStock);

    if (!form.name.trim()) {
      setFormError('Item name is required.');
      return;
    }
    if (!Number.isFinite(prepCost) || prepCost < 0) {
      setFormError('Enter a valid preparation cost.');
      return;
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      setFormError('Enter a valid selling price.');
      return;
    }

    setSavingItem(true);
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        prepCost,
        sellingPrice,
        stockQty: Number.isFinite(stockQty) && stockQty >= 0 ? stockQty : 0,
        minStock: Number.isFinite(minStock) && minStock >= 0 ? minStock : 0,
        supplier: form.supplier.trim(),
        unit: form.unit.trim() || 'pcs',
        priceReason: form.priceReason.trim(),
      };
      const res = await authFetch(form.id ? `/api/products/${form.id}` : '/api/products', {
        method: form.id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save food item.');
      setItemModalOpen(false);
      await loadProducts();
      onChanged();
      onToast(form.id ? `Updated "${payload.name}"` : `Added "${payload.name}"`, 'success');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not save food item.');
    } finally {
      setSavingItem(false);
    }
  };

  const openPriceModal = (item: ProductRecord) => {
    setPriceModalItem(item);
    setPricePrep(String(item.prepCost));
    setPriceSell(String(item.sellingPrice));
    setPriceReason('');
  };

  const handleSavePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!priceModalItem) return;
    setSavingPrice(true);
    try {
      const res = await authFetch(`/api/products/${priceModalItem.id}/price`, {
        method: 'PUT',
        body: JSON.stringify({
          prepCost: Number(pricePrep),
          sellingPrice: Number(priceSell),
          reason: priceReason.trim() || 'Price revision',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update price.');
      setPriceModalItem(null);
      await loadProducts();
      onChanged();
      onToast(`Revised price for "${priceModalItem.name}". Past sales remain unchanged.`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to update price.', 'error');
    } finally {
      setSavingPrice(false);
    }
  };

  const openHistoryModal = async (item: ProductRecord) => {
    setHistoryItem(item);
    setHistoryRows([]);
    setHistoryLoading(true);
    try {
      const res = await authFetch(`/api/products/${item.id}/price-history`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load history.');
      setHistoryRows((data.history ?? []) as PriceHistoryRecord[]);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load price history.', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  const confirmToggleStatus = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const nextActive = !toggleTarget.isActive;
      const res = await authFetch(`/api/products/${toggleTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to change item status.');
      const name = toggleTarget.name;
      setToggleTarget(null);
      await loadProducts();
      onChanged();
      onToast(nextActive ? `Reactivated "${name}"` : `Deactivated "${name}"`, 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setToggling(false);
    }
  };

  const handleSeedStarterMenu = async () => {
    setSeeding(true);
    try {
      const res = await authFetch('/api/products/seed-sample', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load starter menu.');
      await loadProducts();
      onChanged();
      onToast(
        data.inserted > 0
          ? `Added ${data.inserted} Indian canteen menu items.`
          : 'Starter menu items already exist.',
        'success',
      );
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to load starter menu.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const liveProfit = (Number(form.sellingPrice) || 0) - (Number(form.prepCost) || 0);
  const priceModalProfit = (Number(priceSell) || 0) - (Number(pricePrep) || 0);

  return (
    <div className="space-y-5">
      {/* Instant Search + Primary Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div ref={searchWrapRef} className="relative flex-1 max-w-xl">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchFocused(true);
            }}
            placeholder='Search food items instantly (e.g. "Sa" for Samosa, Sandwich)...'
            className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
            aria-label="Search food items"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Instant Autocomplete Suggestions */}
          {searchFocused && products.length > 0 && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
              <div className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-medium text-slate-500">
                {query.trim() ? `Matches for "${query.trim()}"` : 'Frequently sold items'}
              </div>
              {autocompleteMatches.length === 0 ? (
                <div className="px-3.5 py-3 text-sm text-slate-500">
                  No existing food item matches &ldquo;{query.trim()}&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {autocompleteMatches.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setQuery(item.name);
                        setSearchFocused(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {item.name}
                          {!item.isActive && (
                            <span className="ml-2 text-xs font-normal text-slate-500">Inactive</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          {item.category} · Stock {formatNumber(item.stockQty)} {item.unit}
                          {item.previousSellingPrice !== null && (
                            <> · Prev {formatINR(item.previousSellingPrice, true)}</>
                          )}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatINR(item.sellingPrice, true)}
                        </p>
                        <p className="font-mono text-[11px] text-[#0F5132] tabular-nums">
                          +{formatINR(item.profitPerItem, true)} profit
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {canManage && query.trim().length > 0 && !exactMatchExists && (
                <button
                  type="button"
                  onClick={() => openAddModal(query)}
                  className="flex min-h-[44px] w-full items-center gap-2 border-t border-slate-200 bg-emerald-50/60 px-3.5 py-2.5 text-sm font-medium text-[#0F5132] transition-colors hover:bg-emerald-50"
                >
                  <Plus className="h-4 w-4" />
                  Add &ldquo;{query.trim()}&rdquo; as a new food item
                </button>
              )}
            </div>
          )}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {products.length === 0 && (
              <button
                type="button"
                onClick={() => void handleSeedStarterMenu()}
                disabled={seeding}
                className="flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4 text-[#0F5132]" />
                {seeding ? 'Loading...' : 'Load Starter Menu'}
              </button>
            )}
            <button
              type="button"
              onClick={() => openAddModal('')}
              className="flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#146C43] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Add Food Item
            </button>
          </div>
        )}
      </div>

      {/* Category & Status Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            All Categories
          </button>
          {PRODUCT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
          {(
            [
              { id: 'active', label: 'Active' },
              { id: 'all', label: 'All' },
              { id: 'inactive', label: 'Inactive' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === opt.id
                  ? 'bg-[#0F5132] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      {/* Items Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-100 p-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 animate-pulse py-2" />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {products.length === 0 ? 'No food items added yet' : 'No matching food items found'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {products.length === 0
                ? 'Add your snacks, tea, bakery items, or load a starter Indian canteen menu to get started.'
                : 'Try clearing filters or add a new item directly.'}
            </p>
            {canManage && products.length === 0 && (
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleSeedStarterMenu()}
                  disabled={seeding}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Load Starter Menu (12 Items)
                </button>
                <button
                  type="button"
                  onClick={() => openAddModal('')}
                  className="min-h-[42px] rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white hover:bg-[#146C43]"
                >
                  Add First Item
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Item Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Prep Cost</th>
                    <th className="px-4 py-3 text-right">Selling Price</th>
                    <th className="px-4 py-3 text-right">Profit / Item</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((item) => {
                    const isLow = item.isActive && item.stockQty <= item.minStock;
                    const isOut = item.isActive && item.stockQty <= 0;
                    return (
                      <tr key={item.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500">
                            {item.supplier || 'No supplier'} · {formatNumber(item.totalSoldQty)} sold
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{item.category}</td>
                        <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                          {formatINR(item.prepCost, true)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatINR(item.sellingPrice, true)}
                          </div>
                          {item.previousSellingPrice !== null && (
                            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                              Prev {formatINR(item.previousSellingPrice, true)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div
                            className={`font-mono font-medium tabular-nums ${
                              item.profitPerItem >= 0 ? 'text-[#0F5132]' : 'text-red-700'
                            }`}
                          >
                            {formatINR(item.profitPerItem, true)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {item.marginPercent.toFixed(0)}%
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div
                            className={`font-mono font-medium tabular-nums ${
                              isOut
                                ? 'text-red-700'
                                : isLow
                                  ? 'text-amber-700'
                                  : 'text-slate-800'
                            }`}
                          >
                            {formatNumber(item.stockQty)} {item.unit}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            Min {formatNumber(item.minStock)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium">
                          {!item.isActive ? (
                            <span className="text-slate-500">Inactive</span>
                          ) : isOut ? (
                            <span className="text-red-700">Out of stock</span>
                          ) : isLow ? (
                            <span className="text-amber-700">Low stock</span>
                          ) : (
                            <span className="text-[#166534]">Active</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => void openHistoryModal(item)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              title="Price history"
                              aria-label={`Price history for ${item.name}`}
                            >
                              <History className="h-4 w-4" />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openPriceModal(item)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-[#0F5132]"
                                  title="Revise price"
                                  aria-label={`Revise price for ${item.name}`}
                                >
                                  <IndianRupee className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                  title="Edit item"
                                  aria-label={`Edit ${item.name}`}
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setToggleTarget(item)}
                                  className="ml-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
                                >
                                  {item.isActive ? 'Deactivate' : 'Activate'}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Rows */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filteredProducts.map((item) => {
                const isLow = item.isActive && item.stockQty <= item.minStock;
                const isOut = item.isActive && item.stockQty <= 0;
                return (
                  <div key={item.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          {item.category} · {!item.isActive ? 'Inactive' : isOut ? 'Out of stock' : isLow ? 'Low stock' : 'Active'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                          {formatINR(item.sellingPrice, true)}
                        </p>
                        <p className="font-mono text-xs text-[#0F5132] tabular-nums">
                          +{formatINR(item.profitPerItem, true)} profit
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="font-mono tabular-nums">
                        Cost {formatINR(item.prepCost, true)} · Stock {formatNumber(item.stockQty)} {item.unit}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openHistoryModal(item)}
                          className="min-h-[36px] rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700"
                        >
                          History
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openPriceModal(item)}
                              className="min-h-[36px] rounded-md border border-slate-200 px-2.5 text-xs font-medium text-[#0F5132]"
                            >
                              Price
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="min-h-[36px] rounded-md border border-slate-200 px-2.5 text-xs font-medium text-slate-700"
                            >
                              Edit
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      {itemModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-6 shadow-xl sm:rounded-xl">
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {form.id ? 'Edit Food Item' : 'Add Food Item'}
              </h3>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="mt-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Item Name</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Samosa, Masala Tea, Veg Puff"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15"
                />
                {similarWarningItems.length > 0 && (
                  <p className="mt-1.5 text-xs text-amber-800">
                    Possible duplicate: {similarWarningItems.map((p) => p.name).join(', ')}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as ProductCategory }))}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                  >
                    {PRODUCT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Unit</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                    placeholder="pcs, cup, plate"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Prep / Purchase Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.prepCost}
                    onChange={(e) => setForm((f) => ({ ...f, prepCost: e.target.value }))}
                    placeholder="6.00"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Selling Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.sellingPrice}
                    onChange={(e) => setForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                    placeholder="12.00"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs">
                <span className="text-slate-600">Profit per item</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    liveProfit >= 0 ? 'text-[#0F5132]' : 'text-red-700'
                  }`}
                >
                  {formatINR(liveProfit, true)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Available Stock</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={form.stockQty}
                    onChange={(e) => setForm((f) => ({ ...f, stockQty: e.target.value }))}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Minimum Stock Alert</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={form.minStock}
                    onChange={(e) => setForm((f) => ({ ...f, minStock: e.target.value }))}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Supplier (Optional)</label>
                <input
                  type="text"
                  value={form.supplier}
                  onChange={(e) => setForm((f) => ({ ...f, supplier: e.target.value }))}
                  placeholder="In-house Kitchen or bakery name"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                />
              </div>

              {form.id && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Price change note (recorded if rate changed)
                  </label>
                  <input
                    type="text"
                    value={form.priceReason}
                    onChange={(e) => setForm((f) => ({ ...f, priceReason: e.target.value }))}
                    placeholder="e.g. Oil & potato rate increase"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingItem}
                  className="min-h-[42px] rounded-lg bg-[#0F5132] px-5 text-sm font-medium text-white hover:bg-[#146C43] disabled:opacity-60"
                >
                  {savingItem ? 'Saving...' : form.id ? 'Save Changes' : 'Add Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Price Revision Modal */}
      {priceModalItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Revise Price</h3>
                <p className="text-xs text-slate-500">
                  {priceModalItem.name} · Past sales keep their original price
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPriceModalItem(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePrice} className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">New Prep Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={pricePrep}
                    onChange={(e) => setPricePrep(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">New Selling Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={priceSell}
                    onChange={(e) => setPriceSell(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs">
                <span className="text-slate-600">Updated profit per item</span>
                <span className={`font-mono font-semibold tabular-nums ${priceModalProfit >= 0 ? 'text-[#0F5132]' : 'text-red-700'}`}>
                  {formatINR(priceModalProfit, true)}
                </span>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Reason</label>
                <input
                  type="text"
                  value={priceReason}
                  onChange={(e) => setPriceReason(e.target.value)}
                  placeholder="e.g. Ingredient cost revision"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#0F5132] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setPriceModalItem(null)}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPrice}
                  className="min-h-[42px] rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43] disabled:opacity-60"
                >
                  {savingPrice ? 'Saving...' : 'Save New Price'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Price History Modal */}
      {historyItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Price History</h3>
                <p className="text-xs text-slate-500">
                  {historyItem.name} · Current {formatINR(historyItem.sellingPrice, true)} / cost {formatINR(historyItem.prepCost, true)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryItem(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-5">
              {historyLoading ? (
                <p className="text-sm text-slate-500">Loading price changes...</p>
              ) : historyRows.length === 0 ? (
                <p className="text-sm text-slate-500">No price revisions recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {historyRows.map((h) => (
                    <div key={h.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                      <div>
                        <p className="font-mono font-medium text-slate-900 tabular-nums">
                          {h.oldSellingPrice !== null
                            ? `${formatINR(h.oldSellingPrice, true)} → ${formatINR(h.newSellingPrice, true)}`
                            : `Set to ${formatINR(h.newSellingPrice, true)}`}
                        </p>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          Cost:{' '}
                          {h.oldPrepCost !== null
                            ? `${formatINR(h.oldPrepCost, true)} → ${formatINR(h.newPrepCost, true)}`
                            : formatINR(h.newPrepCost, true)}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">{h.reason}</p>
                      </div>
                      <div className="text-right text-xs text-slate-500 shrink-0">
                        <p>{formatDateTime(h.changedAt)}</p>
                        <p className="truncate max-w-[140px]">{h.changedByEmail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Deactivate / Activate Confirmation */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate Food Item?' : 'Reactivate Food Item?'}
        description={
          toggleTarget?.isActive
            ? `"${toggleTarget.name}" will be hidden from new daily closing sheets. All past sales and price history stay intact.`
            : `"${toggleTarget?.name}" will appear again on Daily Sales closing sheets.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={() => void confirmToggleStatus()}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
