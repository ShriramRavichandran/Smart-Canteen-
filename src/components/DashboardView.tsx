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
  Area,
  AreaChart,
} from 'recharts';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { daysAgoISO, formatINR, formatNumber, startOfMonthISO, todayISO } from '../lib/format.ts';
import type { DashboardSummary } from '../types/api.ts';

interface DashboardViewProps {
  onNavigate: (tab: 'daily-sales' | 'items') => void;
  refreshTrigger: number;
}

type Preset = '7d' | '14d' | 'month' | 'custom';

export function DashboardView({ onNavigate, refreshTrigger }: DashboardViewProps) {
  const [preset, setPreset] = useState<Preset>('14d');
  const [fromDate, setFromDate] = useState(daysAgoISO(13));
  const [toDate, setToDate] = useState(todayISO());
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/dashboard?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load dashboard.');
      setSummary(data as DashboardSummary);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshTrigger]);

  const applyPreset = (next: Preset) => {
    setPreset(next);
    const today = todayISO();
    if (next === '7d') {
      setFromDate(daysAgoISO(6));
      setToDate(today);
    } else if (next === '14d') {
      setFromDate(daysAgoISO(13));
      setToDate(today);
    } else if (next === 'month') {
      setFromDate(startOfMonthISO());
      setToDate(today);
    }
  };

  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Range Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
          {(
            [
              { id: '7d', label: '7 Days' },
              { id: '14d', label: '14 Days' },
              { id: 'month', label: 'This Month' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                preset === item.id
                  ? 'bg-[#0F5132] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {preset === 'custom' && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="font-mono text-xs text-slate-800 focus:outline-none"
                aria-label="From date"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                max={todayISO()}
                onChange={(e) => setToDate(e.target.value)}
                className="font-mono text-xs text-slate-800 focus:outline-none"
                aria-label="To date"
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      {summary && (
        <>
          {/* Onboarding Empty State */}
          {summary.counts.totalProducts === 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-8">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Set up your canteen menu to start tracking sales
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-600">
                Add your food items manually or load a 12-item Indian canteen starter menu (Samosa, Tea, Veg Puff, Sandwich, and more) in Food Items. Once items are added, Daily Sales will auto-load them every day.
              </p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('items')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F5132] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#146C43]"
                >
                  Open Food Items
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* KPI Strip (Full-width single elevation) */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Today&apos;s Revenue</p>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatINR(summary.today.revenue)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Expenses {formatINR(summary.today.expenses)} · {summary.today.entriesCount} {summary.today.entriesCount === 1 ? 'entry' : 'entries'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Today&apos;s Net Profit</p>
              <p className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${summary.today.netProfit >= 0 ? 'text-[#0F5132]' : 'text-red-700'}`}>
                {formatINR(summary.today.netProfit)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Gross {formatINR(summary.today.profit)} · COGS {formatINR(summary.today.cost)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Month Revenue</p>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatINR(summary.month.revenue)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Op. Expenses {formatINR(summary.month.expenses)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Month Net Profit</p>
              <p className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${summary.month.netProfit >= 0 ? 'text-[#0F5132]' : 'text-red-700'}`}>
                {formatINR(summary.month.netProfit)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                {summary.month.marginPercent.toFixed(1)}% net margin · {summary.counts.lowStockCount + summary.counts.lowStockIngredientsCount} low stock
              </p>
            </div>
          </div>

          {/* Secondary Grocery & LPG Cylinder Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 py-2.5 text-xs text-slate-600">
            <span>
              Month Grocery Spend: <strong className="font-mono text-slate-900 tabular-nums">{formatINR(summary.month.grocerySpend)}</strong>
              {' · '}LPG Spend: <strong className="font-mono text-slate-900 tabular-nums">{formatINR(summary.month.cylinderSpend)}</strong>
              {summary.counts.lowStockIngredientsCount > 0 && (
                <>
                  {' · '}
                  <span className="font-medium text-amber-800">
                    {summary.counts.lowStockIngredientsCount} ingredient shortage{summary.counts.lowStockIngredientsCount === 1 ? '' : 's'}
                  </span>
                </>
              )}
            </span>
            <span className="text-slate-500">
              {summary.nextCylinderReminder
                ? `Next LPG est. ${summary.nextCylinderReminder.estimatedReplacementDate} (${summary.nextCylinderReminder.daysRemaining < 0 ? `${Math.abs(summary.nextCylinderReminder.daysRemaining)}d overdue` : `${summary.nextCylinderReminder.daysRemaining}d left`})`
                : `Active items: ${summary.counts.activeProducts} / ${summary.counts.totalProducts}`}
            </span>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-baseline justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Daily Sales &amp; Profit Trend
                  </h2>
                  <p className="text-xs text-slate-500">Revenue and estimated profit in INR (₹)</p>
                </div>
                {summary.selectedRange.daysRecorded === 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('daily-sales')}
                    className="text-xs font-medium text-[#0F5132] hover:underline whitespace-nowrap shrink-0"
                  >
                    Record first sale
                  </button>
                )}
              </div>
              <div className="h-[270px] w-full">
                {summary.dailyTrend.some((d) => d.revenue > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={summary.dailyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tickFormatter={(v) => `₹${v}`}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        formatter={(value: unknown, name: unknown) => [formatINR(Number(value), true), String(name)]}
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #E2E8F0',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Revenue"
                        stroke="#0F5132"
                        fill="#0F5132"
                        fillOpacity={0.1}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="profit"
                        name="Est. Profit"
                        stroke="#D97706"
                        fill="#D97706"
                        fillOpacity={0.08}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-6 text-center">
                    <p className="text-sm font-medium text-slate-700">No sales recorded in this date range</p>
                    <p className="mt-1 text-xs text-slate-500">Submit a daily closing entry to see sales and profit trends.</p>
                    <button
                      type="button"
                      onClick={() => onNavigate('daily-sales')}
                      className="mt-4 min-h-[38px] rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white hover:bg-[#146C43]"
                    >
                      Open Daily Sales
                    </button>
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Product-Wise Revenue &amp; Profit
                </h2>
                <p className="text-xs text-slate-500">Top items sold during the selected period</p>
              </div>
              <div className="h-[270px] w-full">
                {summary.productPerformance.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={summary.productPerformance.slice(0, 7)}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tickFormatter={(v) => `₹${v}`}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        formatter={(value: unknown, name: unknown) => [formatINR(Number(value), true), String(name)]}
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #E2E8F0',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="revenue" name="Revenue" fill="#334155" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="profit" name="Est. Profit" fill="#0F5132" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-6 text-center">
                    <p className="text-sm font-medium text-slate-700">No item-level sales yet</p>
                    <p className="mt-1 text-xs text-slate-500">Top revenue and profit items will appear once closing sheets are saved.</p>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Operational Lists */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Best Sellers */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900">Best-Selling Items</h2>
              <p className="mt-0.5 text-xs text-slate-500">By units sold in selected range</p>
              {summary.bestSellers.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">No sales data yet.</p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {summary.bestSellers.map((item) => (
                    <div key={item.productId} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">{item.category}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatNumber(item.qty)}
                        </p>
                        <p className="font-mono text-xs text-[#0F5132] tabular-nums">{formatINR(item.profit)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Least Sellers */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900">Slow-Moving Items</h2>
              <p className="mt-0.5 text-xs text-slate-500">Lowest units sold in selected range</p>
              {summary.leastSellers.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">No sales data yet.</p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {summary.leastSellers.map((item) => (
                    <div key={item.productId} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">{item.category}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatNumber(item.qty)}
                        </p>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">{formatINR(item.revenue)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Low Stock Alerts */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900">Low-Stock Alerts</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {summary.counts.lowStockCount} at or below minimum
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('items')}
                  className="text-xs font-medium text-[#0F5132] hover:underline whitespace-nowrap shrink-0"
                >
                  Restock
                </button>
              </div>
              {summary.lowStockItems.length === 0 ? (
                <p className="mt-4 text-xs text-[#166534]">All active food items are above minimum stock.</p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {summary.lowStockItems.slice(0, 6).map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          {item.category} · Min {formatNumber(item.minStock)} {item.unit}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                          item.stockQty <= 0 ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {item.stockQty <= 0
                          ? 'Out of stock'
                          : `${formatNumber(item.stockQty)} ${item.unit}`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
