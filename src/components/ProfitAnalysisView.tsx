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
import { authFetch } from '../lib/firebase.ts';
import { formatINR, formatNumber } from '../lib/format.ts';
import type { MonthlyProfitLoss } from '../types/api.ts';

function currentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function ProfitAnalysisView() {
  const [month, setMonth] = useState(currentMonthStr());
  const [report, setReport] = useState<MonthlyProfitLoss | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/reports/profit?month=${encodeURIComponent(month)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load Profit & Loss.');
      setReport(data as MonthlyProfitLoss);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load Profit & Loss.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const compareData = report
    ? [
        {
          metric: 'Revenue',
          Previous: report.previous.revenue,
          Selected: report.current.revenue,
        },
        {
          metric: 'COGS',
          Previous: report.previous.cogs,
          Selected: report.current.cogs,
        },
        {
          metric: 'Op. Expenses',
          Previous: report.previous.operatingExpenses,
          Selected: report.current.operatingExpenses,
        },
        {
          metric: 'Net Profit',
          Previous: report.previous.netOperatingProfit,
          Selected: report.current.netOperatingProfit,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Strict Monthly Profit &amp; Loss
          </h2>
          <p className="text-xs text-slate-500">
            Net Operating Profit = Revenue − COGS − Operating Expenses. Grocery purchases are tracked separately as cash flow.
          </p>
        </div>
        <input
          type="month"
          value={month}
          max={currentMonthStr()}
          onChange={(e) => setMonth(e.target.value)}
          className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900"
          aria-label="Select month"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {loading && !report ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : report ? (
        <>
          {/* Operating Profit Summary */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Total Revenue</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {formatINR(report.current.revenue)}
              </p>
              <p className="mt-1 text-xs text-slate-500">{report.current.salesDays} active days</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Cost of Goods Sold (COGS)</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {formatINR(report.current.cogs)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Recipe logged: {formatINR(report.current.recipeConsumptionValue)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Operating Expenses</p>
              <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {formatINR(report.current.operatingExpenses)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Includes LPG: {formatINR(report.current.cylinderExpenses)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs text-slate-500">Net Operating Profit</p>
              <p className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${report.current.netOperatingProfit >= 0 ? 'text-[#0F5132]' : 'text-red-700'}`}>
                {formatINR(report.current.netOperatingProfit)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {report.current.profitMarginPercent.toFixed(1)}% net margin
              </p>
            </div>
          </div>

          {/* Separate Cash Flow & Inventory Reconciliation */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Grocery Cash Purchases</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {formatINR(report.current.groceryCashPurchases)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Not subtracted twice from profit</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Current Inventory Asset Value</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {formatINR(report.inventoryAssetValue)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Remaining raw materials on hand</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Operating Cash Flow</p>
              <p className={`mt-1 font-mono text-lg font-semibold tabular-nums ${report.current.operatingCashFlow >= 0 ? 'text-[#0F5132]' : 'text-red-700'}`}>
                {formatINR(report.current.operatingCashFlow)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Revenue − Groceries − Op. Expenses</p>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Month-over-Month Comparison ({report.previousMonth} vs {report.month})
              </h3>
              <div className="mt-4 h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={compareData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(v) => `₹${v}`} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={58} />
                    <Tooltip formatter={(v: unknown) => formatINR(Number(v), true)} contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Previous" name={report.previousMonth} fill="#94A3B8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Selected" name={report.month} fill="#0F5132" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Operating Expense Breakdown
              </h3>
              {report.expenseBreakdown.length === 0 ? (
                <p className="mt-6 text-xs text-slate-500">No operating expenses recorded in {report.month}.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {report.expenseBreakdown.map((item) => (
                    <div key={item.category}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{item.category}</span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          {formatINR(item.amount, true)} · {item.sharePercent.toFixed(0)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-[#0F5132]" style={{ width: `${Math.min(100, item.sharePercent)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Product Profitability */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900">Most Profitable Items</h3>
              {report.topProfitableProducts.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No sales recorded this month.</p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100">
                  {report.topProfitableProducts.map((p) => (
                    <div key={p.productId} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">{formatNumber(p.qty)} sold · {p.marginPercent.toFixed(0)}% margin</p>
                      </div>
                      <span className="font-mono font-semibold text-[#0F5132] tabular-nums">{formatINR(p.profit, true)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900">Lowest Profit Items</h3>
              {report.leastProfitableProducts.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No sales recorded this month.</p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100">
                  {report.leastProfitableProducts.map((p) => (
                    <div key={p.productId} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">{formatNumber(p.qty)} sold · {p.marginPercent.toFixed(0)}% margin</p>
                      </div>
                      <span className="font-mono font-semibold text-slate-800 tabular-nums">{formatINR(p.profit, true)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
