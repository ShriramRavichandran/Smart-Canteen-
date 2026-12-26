import { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { daysAgoISO, formatINR, startOfMonthISO, todayISO } from '../lib/format.ts';
import type { ReportExportData, ReportType } from '../types/api.ts';

interface ReportsViewProps {
  businessName: string;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

const REPORT_TYPES: Array<{ id: ReportType; label: string }> = [
  { id: 'sales', label: 'Sales' },
  { id: 'products', label: 'Products' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'cylinders', label: 'LPG Cylinders' },
  { id: 'profit', label: 'Monthly P&L' },
];

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ReportsView({ businessName, onToast }: ReportsViewProps) {
  const [reportType, setReportType] = useState<ReportType>('sales');
  const [fromDate, setFromDate] = useState(startOfMonthISO());
  const [toDate, setToDate] = useState(todayISO());
  const [report, setReport] = useState<ReportExportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ type: reportType, from: fromDate, to: toDate });
      const res = await authFetch(`/api/reports/export?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load report.');
      setReport(data as ReportExportData);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }, [reportType, fromDate, toDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const applyPreset = (preset: 'today' | 'week' | 'month') => {
    const today = todayISO();
    if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'week') {
      setFromDate(daysAgoISO(6));
      setToDate(today);
    } else {
      setFromDate(startOfMonthISO());
      setToDate(today);
    }
  };

  const downloadCSV = () => {
    if (!report) return;
    const lines = [
      report.columns.map(escapeCsvCell).join(','),
      ...report.rows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smart-canteen-${report.type}-${report.from}-to-${report.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Downloaded ${report.title} (CSV).`, 'success');
  };

  const downloadExcel = () => {
    if (!report) return;
    const aoa = [report.columns, ...report.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, report.title.slice(0, 31));
    XLSX.writeFile(wb, `smart-canteen-${report.type}-${report.from}-to-${report.to}.xlsx`);
    onToast(`Downloaded ${report.title} (Excel .xlsx).`, 'success');
  };

  const printPdf = () => {
    window.print();
  };

  return (
    <div className="space-y-5">
      {/* Filters & Export Controls */}
      <div className="no-print rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setReportType(t.id)}
              className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                reportType === t.id
                  ? 'bg-[#0F5132] text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">From</label>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">To</label>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                max={todayISO()}
                onChange={(e) => setToDate(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              />
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset('today')}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => applyPreset('week')}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                7 Days
              </button>
              <button
                type="button"
                onClick={() => applyPreset('month')}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                This Month
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={downloadCSV}
              disabled={!report || loading}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={downloadExcel}
              disabled={!report || loading}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F5132] px-3.5 text-xs font-medium text-white hover:bg-[#146C43] disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={printPdf}
              disabled={!report || loading}
              className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      {/* Printable Report Sheet */}
      <div className="print-card overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {businessName} — {report?.title ?? 'Report'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Period: {fromDate} to {toDate}
          </p>
        </div>

        {loading && !report ? (
          <div className="p-6 text-sm text-slate-500">Building report...</div>
        ) : report ? (
          <>
            <div className="grid grid-cols-2 gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:grid-cols-4">
              {report.summary.map((s) => (
                <div key={s.label}>
                  <p className="text-xs text-slate-500">{s.label}</p>
                  <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {typeof s.value === 'number' && !s.label.includes('Count') && !s.label.includes('Items') && !s.label.includes('Records') && !s.label.includes('Logged') && !s.label.includes('Entries') && !s.label.includes('Cylinders') && !s.label.includes('Qty') && !s.label.includes('%')
                      ? formatINR(s.value, true)
                      : String(s.value)}
                  </p>
                </div>
              ))}
            </div>

            {report.rows.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500">
                No records found for this date range.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                    <tr>
                      {report.columns.map((col) => (
                        <th key={col} className="px-4 py-3 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50/60">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`px-4 py-2.5 whitespace-nowrap ${
                              typeof cell === 'number'
                                ? 'font-mono text-slate-900 tabular-nums'
                                : 'text-slate-700'
                            }`}
                          >
                            {String(cell ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
