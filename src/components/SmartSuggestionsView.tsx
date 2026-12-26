import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, Lightbulb, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../lib/format.ts';
import type { RecommendationsResponse } from '../types/api.ts';

export function SmartSuggestionsView() {
  const [data, setData] = useState<RecommendationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hideExisting, setHideExisting] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/recommendations');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load snack suggestions.');
      setData(json as RecommendationsResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load suggestions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Analyzing your menu, margins, sales velocity, and grocery inventory...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const visibleSuggestions = hideExisting
    ? data.suggestions.filter((s) => !s.alreadyOnMenu)
    : data.suggestions;

  const chartData = visibleSuggestions.slice(0, 7).map((s) => ({
    name: s.name.length > 14 ? `${s.name.slice(0, 14)}…` : s.name,
    'Est. Cost': s.estimatedCost,
    'Suggested Price': s.suggestedPrice,
    'Est. Profit/Item': s.estimatedProfitPerItem,
  }));

  return (
    <div className="space-y-5">
      {/* Prediction Disclaimer Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-xs text-amber-950">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Predicted Estimates — Not Guaranteed Results</p>
          <p className="mt-0.5 leading-relaxed text-amber-900">{data.disclaimer}</p>
        </div>
      </div>

      {/* Analysis Context Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Menu Analyzed</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {data.analyzedProducts}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Stocked Ingredients</p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {data.stockedIngredientsCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Avg. Menu Margin</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#0F5132] tabular-nums">
            {data.avgCurrentMarginPercent}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Top Category</p>
          <p className="mt-1 font-display text-lg font-semibold text-slate-900">
            {data.topCurrentCategory ?? '—'}
          </p>
        </div>
      </div>

      {/* Comparison Chart */}
      {chartData.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Predicted Unit Economics Comparison
              </h2>
              <p className="text-xs text-slate-500">
                Estimated cost vs suggested selling price and predicted profit per item (₹)
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={hideExisting}
                  onChange={(e) => setHideExisting(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-[#0F5132]"
                />
                Hide items already on menu
              </label>
              <button
                type="button"
                onClick={() => void load()}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>
          </div>
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(value) => formatINR(Number(value), true)}
                  contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Est. Cost" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Suggested Price" fill="#0F5132" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Est. Profit/Item" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Suggestions Grid */}
      {visibleSuggestions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Every suggested snack is already on your menu. Uncheck "Hide items already on menu" to view all benchmarks.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleSuggestions.map((item) => (
            <div key={item.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Lightbulb className="h-4 w-4 text-[#0F5132] shrink-0" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      {item.name}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {item.category} · Expected demand: <strong className="text-slate-700">{item.expectedDemand}</strong> (predicted)
                    {item.alreadyOnMenu ? ' · Already on menu' : ''}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-[#0F5132] tabular-nums whitespace-nowrap">
                  {item.marginPercent}% est. margin
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center">
                <div>
                  <p className="text-[11px] text-slate-500">Est. Cost</p>
                  <p className="font-mono text-sm font-semibold text-slate-800 tabular-nums">
                    {formatINR(item.estimatedCost, true)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Suggested Price</p>
                  <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatINR(item.suggestedPrice, true)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Pred. Profit/Item</p>
                  <p className="font-mono text-sm font-semibold text-[#0F5132] tabular-nums">
                    {formatINR(item.estimatedProfitPerItem, true)}
                  </p>
                </div>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-slate-600">{item.reason}</p>

              <div className="mt-3 text-xs text-slate-500">
                <strong className="text-slate-700">Ingredients:</strong> {item.requiredIngredients.join(', ')}
                {item.matchedInventoryIngredients.length > 0 && (
                  <span className="block mt-1 text-[#166534]">
                    Shared with inventory ({item.sharedIngredientPercent}%): {item.matchedInventoryIngredients.join(', ')}
                  </span>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                <span>Est. ~{item.estimatedDailyUnits} units/day (predicted)</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  ~{formatINR(item.estimatedMonthlyProfit)}/mo pred.
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
