import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  Link2,
  RefreshCw,
  Table2,
  Unlink,
} from 'lucide-react';
import {
  authFetch,
  clearSheetsAccessToken,
  connectGoogleSheets,
  getSheetsAccessToken,
} from '../lib/firebase.ts';
import { daysAgoISO, formatDateTime, todayISO } from '../lib/format.ts';
import type { SheetsExportBundle } from '../types/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface GoogleSheetsViewProps {
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

interface LinkedSheetMeta {
  spreadsheetId: string;
  title: string;
  url: string;
  sheets: string[];
  lastSyncedAt?: string;
}

const LINKED_SHEET_KEY = 'smart_canteen_linked_sheet';

function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

function escapeSheetName(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export function GoogleSheetsView({ onToast }: GoogleSheetsViewProps) {
  const [accessToken, setAccessToken] = useState<string | null>(() => getSheetsAccessToken());
  const [connecting, setConnecting] = useState(false);

  const [linked, setLinked] = useState<LinkedSheetMeta | null>(() => {
    try {
      const raw = localStorage.getItem(LINKED_SHEET_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as LinkedSheetMeta;
    } catch {
      return null;
    }
  });

  const [linkInput, setLinkInput] = useState('');
  const [fromDate, setFromDate] = useState(daysAgoISO(29));
  const [toDate, setToDate] = useState(todayISO());

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [bundlePreview, setBundlePreview] = useState<SheetsExportBundle | null>(null);
  const [syncConfirmOpen, setSyncConfirmOpen] = useState(false);
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);

  const [selectedSheetTab, setSelectedSheetTab] = useState<string>('');
  const [remotePreviewRows, setRemotePreviewRows] = useState<string[][]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const persistLinked = (meta: LinkedSheetMeta | null) => {
    setLinked(meta);
    try {
      if (meta) {
        localStorage.setItem(LINKED_SHEET_KEY, JSON.stringify(meta));
      } else {
        localStorage.removeItem(LINKED_SHEET_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const token = await connectGoogleSheets();
      setAccessToken(token);
      onToast('Google Sheets connected for this session.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not connect Google Sheets.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setConnecting(false);
    }
  };

  const handleAuthExpired = useCallback(() => {
    clearSheetsAccessToken();
    setAccessToken(null);
    setErrorMsg('Your Google Sheets session expired. Please reconnect to continue.');
  }, []);

  const fetchSpreadsheetMetadata = useCallback(
    async (spreadsheetId: string, token: string): Promise<LinkedSheetMeta> => {
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,spreadsheetUrl,sheets.properties.title`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (res.status === 401 || res.status === 403) {
        handleAuthExpired();
        throw new Error('Google Sheets permission expired or was denied. Please reconnect.');
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || 'Could not open that Google Sheet.');
      }
      const sheets = ((data.sheets ?? []) as Array<{ properties?: { title?: string } }>)
        .map((s) => s.properties?.title || '')
        .filter(Boolean);
      return {
        spreadsheetId,
        title: data.properties?.title || 'Smart Canteen Ledger',
        url: data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        sheets,
      };
    },
    [handleAuthExpired],
  );

  const loadRemoteTabPreview = useCallback(
    async (spreadsheetId: string, tabName: string, token: string) => {
      if (!tabName) return;
      setLoadingPreview(true);
      setErrorMsg(null);
      try {
        const range = `${escapeSheetName(tabName)}!A1:K25`;
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (res.status === 401 || res.status === 403) {
          handleAuthExpired();
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error?.message || 'Could not read tab preview.');
        }
        setRemotePreviewRows((data.values ?? []) as string[][]);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not read tab preview.');
      } finally {
        setLoadingPreview(false);
      }
    },
    [handleAuthExpired],
  );

  useEffect(() => {
    if (accessToken && linked && linked.sheets.length > 0 && !selectedSheetTab) {
      setSelectedSheetTab(linked.sheets[0]);
    }
  }, [accessToken, linked, selectedSheetTab]);

  useEffect(() => {
    if (accessToken && linked && selectedSheetTab) {
      void loadRemoteTabPreview(linked.spreadsheetId, selectedSheetTab, accessToken);
    }
  }, [accessToken, linked, selectedSheetTab, loadRemoteTabPreview]);

  const fetchExportBundle = async (): Promise<SheetsExportBundle> => {
    const qs = new URLSearchParams({ from: fromDate, to: toDate });
    const res = await authFetch(`/api/sheets/export-bundle?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to prepare canteen data.');
    return data as SheetsExportBundle;
  };

  const handleLinkExisting = async () => {
    const token = getSheetsAccessToken() ?? accessToken;
    if (!token) {
      setErrorMsg('Connect Google Sheets first.');
      return;
    }
    const id = parseSpreadsheetId(linkInput);
    if (!id) {
      setErrorMsg('Paste a valid Google Sheets URL or spreadsheet ID.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const meta = await fetchSpreadsheetMetadata(id, token);
      persistLinked(meta);
      setSelectedSheetTab(meta.sheets[0] ?? '');
      setLinkInput('');
      onToast(`Linked "${meta.title}".`, 'success');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to link spreadsheet.');
    } finally {
      setBusy(false);
    }
  };

  const prepareCreateSheet = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const bundle = await fetchExportBundle();
      setBundlePreview(bundle);
      setCreateConfirmOpen(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare data.');
    } finally {
      setBusy(false);
    }
  };

  const executeCreateSheet = async () => {
    const token = getSheetsAccessToken() ?? accessToken;
    if (!token || !bundlePreview) {
      setCreateConfirmOpen(false);
      return;
    }
    setCreateConfirmOpen(false);
    setBusy(true);
    setErrorMsg(null);
    try {
      const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          properties: {
            title: `${bundlePreview.businessName} — Ledger (${bundlePreview.month})`,
          },
          sheets: bundlePreview.tabs.map((tab, idx) => ({
            properties: {
              title: tab.title,
              index: idx,
              gridProperties: { frozenRowCount: 1 },
            },
          })),
        }),
      });
      if (createRes.status === 401 || createRes.status === 403) {
        handleAuthExpired();
        return;
      }
      const created = await createRes.json();
      if (!createRes.ok) {
        throw new Error(created?.error?.message || 'Could not create Google Sheet.');
      }

      const spreadsheetId = created.spreadsheetId as string;
      const valueData = bundlePreview.tabs.map((tab) => ({
        range: `${escapeSheetName(tab.title)}!A1`,
        values: tab.rows,
      }));

      const writeRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: valueData,
          }),
        },
      );
      if (writeRes.status === 401 || writeRes.status === 403) {
        handleAuthExpired();
        return;
      }
      if (!writeRes.ok) {
        const errData = await writeRes.json().catch(() => ({}));
        throw new Error(errData?.error?.message || 'Spreadsheet created, but writing rows failed.');
      }

      const meta: LinkedSheetMeta = {
        spreadsheetId,
        title: created.properties?.title || `${bundlePreview.businessName} — Ledger`,
        url: created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        sheets: bundlePreview.tabs.map((t) => t.title),
        lastSyncedAt: new Date().toISOString(),
      };
      persistLinked(meta);
      setSelectedSheetTab(meta.sheets[0] ?? '');
      onToast('Created and synced your new Google Sheet.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create Google Sheet.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const prepareSyncUpdate = async () => {
    if (!linked) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const bundle = await fetchExportBundle();
      setBundlePreview(bundle);
      setSyncConfirmOpen(true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare canteen data.');
    } finally {
      setBusy(false);
    }
  };

  const executeSyncUpdate = async () => {
    const token = getSheetsAccessToken() ?? accessToken;
    if (!token || !linked || !bundlePreview) {
      setSyncConfirmOpen(false);
      return;
    }
    setSyncConfirmOpen(false);
    setBusy(true);
    setErrorMsg(null);
    try {
      // Refresh live sheet metadata first so we never assume tab names exist
      const latestMeta = await fetchSpreadsheetMetadata(linked.spreadsheetId, token);
      const existingTitles = new Set(latestMeta.sheets);

      const missingTabs = bundlePreview.tabs
        .filter((t) => !existingTitles.has(t.title))
        .map((t) => ({
          addSheet: {
            properties: {
              title: t.title,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        }));

      if (missingTabs.length > 0) {
        const addRes = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(linked.spreadsheetId)}:batchUpdate`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ requests: missingTabs }),
          },
        );
        if (addRes.status === 401 || addRes.status === 403) {
          handleAuthExpired();
          return;
        }
        if (!addRes.ok) {
          const errData = await addRes.json().catch(() => ({}));
          throw new Error(errData?.error?.message || 'Could not add missing tabs to Google Sheet.');
        }
      }

      // Clear target ranges on our managed tabs so stale rows do not linger
      const rangesToClear = bundlePreview.tabs.map((t) => `${escapeSheetName(t.title)}!A1:Z5000`);
      const clearRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(linked.spreadsheetId)}/values:batchClear`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ranges: rangesToClear }),
        },
      );
      if (clearRes.status === 401 || clearRes.status === 403) {
        handleAuthExpired();
        return;
      }
      if (!clearRes.ok) {
        const errData = await clearRes.json().catch(() => ({}));
        throw new Error(errData?.error?.message || 'Could not clear existing tab rows before updating.');
      }

      // Write updated rows
      const updateRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(linked.spreadsheetId)}/values:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: bundlePreview.tabs.map((t) => ({
              range: `${escapeSheetName(t.title)}!A1`,
              values: t.rows,
            })),
          }),
        },
      );
      if (updateRes.status === 401 || updateRes.status === 403) {
        handleAuthExpired();
        return;
      }
      if (!updateRes.ok) {
        const errData = await updateRes.json().catch(() => ({}));
        throw new Error(errData?.error?.message || 'Failed to write updated rows to Google Sheets.');
      }

      const refreshedMeta = await fetchSpreadsheetMetadata(linked.spreadsheetId, token);
      const updatedMeta: LinkedSheetMeta = {
        ...refreshedMeta,
        lastSyncedAt: new Date().toISOString(),
      };
      persistLinked(updatedMeta);
      const activeTab = updatedMeta.sheets.includes(selectedSheetTab)
        ? selectedSheetTab
        : (updatedMeta.sheets[0] ?? '');
      setSelectedSheetTab(activeTab);
      if (activeTab) {
        await loadRemoteTabPreview(updatedMeta.spreadsheetId, activeTab, token);
      }
      onToast(`Updated "${updatedMeta.title}" with latest canteen data.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sheets update failed.';
      setErrorMsg(msg);
      onToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Connection Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Google Sheets Sync
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Create, preview, and update a live Google Sheet containing Daily Sales, Food Items, Groceries, Expenses, and Monthly P&amp;L.
            </p>
          </div>
          {accessToken ? (
            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#166534]">
                <CheckCircle2 className="h-4 w-4" />
                Connected
              </span>
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting}
              className="flex min-h-[42px] items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              {connecting ? 'Connecting...' : 'Connect Google Sheets'}
            </button>
          )}
        </div>

        <p className="mt-3 text-xs text-slate-500">
          For security, your Google Sheets access token is kept in memory only and cleared when you sign out or reload the page. Every update asks for your confirmation before overwriting cells.
        </p>

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Date Range + Create / Link Controls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Sync Date Range
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">From</label>
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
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
                className="min-h-[42px] w-full rounded-lg border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void prepareCreateSheet()}
              disabled={!accessToken || busy}
              className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43] disabled:opacity-50"
            >
              <FilePlus2 className="h-4 w-4" />
              Create New Sheet
            </button>

            {linked && (
              <button
                type="button"
                onClick={() => void prepareSyncUpdate()}
                disabled={!accessToken || busy}
                className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#0F5132] bg-emerald-50 px-4 text-sm font-semibold text-[#0F5132] hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
                Update Linked Sheet
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Link Existing Google Sheet
          </h3>
          <p className="text-xs text-slate-500">
            Paste a Google Sheet URL or spreadsheet ID that you have edit access to.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="min-h-[42px] flex-1 rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleLinkExisting()}
              disabled={!accessToken || busy || !linkInput.trim()}
              className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Link2 className="h-4 w-4" />
              Link Sheet
            </button>
          </div>

          {linked && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{linked.title}</p>
                <p className="text-xs text-slate-500">
                  {linked.lastSyncedAt ? `Last updated ${formatDateTime(linked.lastSyncedAt)}` : `${linked.sheets.length} tab(s)`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={linked.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-[#0F5132] hover:bg-emerald-50"
                >
                  Open
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    persistLinked(null);
                    setRemotePreviewRows([]);
                    setSelectedSheetTab('');
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  <Unlink className="h-3 w-3" />
                  Unlink
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Preview of Linked Sheet */}
      {linked && accessToken && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Table2 className="h-4 w-4 text-[#0F5132]" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Live Sheet Preview
              </h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {linked.sheets.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setSelectedSheetTab(tab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    selectedSheetTab === tab
                      ? 'bg-[#0F5132] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {loadingPreview ? (
            <div className="p-6 text-sm text-slate-500">Reading rows from Google Sheets...</div>
          ) : remotePreviewRows.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No rows found in "{selectedSheetTab}" yet. Click "Update Linked Sheet" to write canteen data.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600">
                  <tr>
                    {remotePreviewRows[0].map((cell, idx) => (
                      <th key={idx} className="px-3.5 py-2.5 whitespace-nowrap">
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {remotePreviewRows.slice(1).map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/60">
                      {remotePreviewRows[0].map((_, cIdx) => (
                        <td key={cIdx} className="px-3.5 py-2 font-mono text-slate-800 whitespace-nowrap">
                          {row[cIdx] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialog: Create New Sheet */}
      <ConfirmDialog
        open={createConfirmOpen}
        title="Create a new Google Sheet?"
        description={
          bundlePreview
            ? `This will create "${bundlePreview.businessName} — Ledger (${bundlePreview.month})" in your Google Drive and populate 5 tabs: ${bundlePreview.tabs.map((t) => `${t.title} (${t.rowCount} rows)`).join(', ')}.`
            : 'This will create a new Google Sheet with your canteen data.'
        }
        confirmLabel="Create & Sync"
        onConfirm={() => void executeCreateSheet()}
        onCancel={() => setCreateConfirmOpen(false)}
      />

      {/* Confirmation Dialog: Overwrite/Update Linked Sheet */}
      <ConfirmDialog
        open={syncConfirmOpen}
        title={`Update "${linked?.title ?? 'Google Sheet'}"?`}
        description={
          bundlePreview
            ? `This will clear and overwrite rows in these 5 tabs for ${fromDate} to ${toDate}: ${bundlePreview.tabs.map((t) => `${t.title} (${t.rowCount} rows)`).join(', ')}. Other custom tabs in your spreadsheet will not be modified.`
            : 'This will overwrite matching tabs in your linked Google Sheet.'
        }
        confirmLabel="Overwrite & Update"
        tone="danger"
        onConfirm={() => void executeSyncUpdate()}
        onCancel={() => setSyncConfirmOpen(false)}
      />
    </div>
  );
}
