import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ChefHat,
  ClipboardList,
  DatabaseBackup,
  FileBarChart2,
  Flame,
  History,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingBasket,
  Table2,
  TrendingUp,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import type { MeResponse } from './types/api.ts';
import { useOfflineSync } from './hooks/useOfflineSync.ts';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SignInScreen } from './components/SignInScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DailySalesView } from './components/DailySalesView.tsx';
import { FoodItemsView } from './components/FoodItemsView.tsx';
import { GroceriesView } from './components/GroceriesView.tsx';
import { RecipesView } from './components/RecipesView.tsx';
import { CylindersView } from './components/CylindersView.tsx';
import { ExpensesView } from './components/ExpensesView.tsx';
import { ProfitAnalysisView } from './components/ProfitAnalysisView.tsx';
import { SmartSuggestionsView } from './components/SmartSuggestionsView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { GoogleSheetsView } from './components/GoogleSheetsView.tsx';
import { BackupView } from './components/BackupView.tsx';
import { AuditLogView, SettingsView } from './components/AuditSettingsView.tsx';

type ActiveTab =
  | 'dashboard'
  | 'daily-sales'
  | 'items'
  | 'groceries'
  | 'recipes'
  | 'cylinders'
  | 'expenses'
  | 'profit'
  | 'suggestions'
  | 'reports'
  | 'sheets'
  | 'backup'
  | 'audit'
  | 'settings';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  roles: Array<'OWNER' | 'MANAGER' | 'CASHIER'>;
  primaryMobile?: boolean;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard, roles: ['OWNER', 'MANAGER', 'CASHIER'], primaryMobile: true },
  { id: 'daily-sales', label: 'Daily Sales', shortLabel: 'Sales', icon: ClipboardList, roles: ['OWNER', 'MANAGER', 'CASHIER'], primaryMobile: true },
  { id: 'items', label: 'Food Items', shortLabel: 'Items', icon: UtensilsCrossed, roles: ['OWNER', 'MANAGER', 'CASHIER'], primaryMobile: true },
  { id: 'groceries', label: 'Groceries', shortLabel: 'Grocery', icon: ShoppingBasket, roles: ['OWNER', 'MANAGER'] },
  { id: 'recipes', label: 'Recipes & COGS', shortLabel: 'Recipes', icon: ChefHat, roles: ['OWNER', 'MANAGER'] },
  { id: 'cylinders', label: 'LPG Cylinders', shortLabel: 'LPG', icon: Flame, roles: ['OWNER', 'MANAGER'] },
  { id: 'expenses', label: 'Expenses', shortLabel: 'Expenses', icon: Receipt, roles: ['OWNER', 'MANAGER'] },
  { id: 'profit', label: 'Profit & Loss', shortLabel: 'P&L', icon: TrendingUp, roles: ['OWNER', 'MANAGER'], primaryMobile: true },
  { id: 'suggestions', label: 'Smart Suggestions', shortLabel: 'Ideas', icon: Lightbulb, roles: ['OWNER', 'MANAGER'] },
  { id: 'reports', label: 'Reports & Export', shortLabel: 'Reports', icon: FileBarChart2, roles: ['OWNER', 'MANAGER'] },
  { id: 'sheets', label: 'Google Sheets', shortLabel: 'Sheets', icon: Table2, roles: ['OWNER', 'MANAGER'] },
  { id: 'backup', label: 'Backup & Restore', shortLabel: 'Backup', icon: DatabaseBackup, roles: ['OWNER'] },
  { id: 'audit', label: 'Audit Log', shortLabel: 'Audit', icon: History, roles: ['OWNER', 'MANAGER'] },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [loadingMe, setLoadingMe] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3800);
  }, []);

  const loadMe = useCallback(async () => {
    setLoadingMe(true);
    setMeError(null);
    try {
      const res = await authFetch('/api/me');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load your canteen account.');
      setMe(data as MeResponse);
    } catch (err: unknown) {
      setMeError(err instanceof Error ? err.message : 'Unable to connect to the server.');
    } finally {
      setLoadingMe(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void loadMe();
      } else {
        setMe(null);
        setMeError(null);
      }
    });
    return () => unsub();
  }, [loadMe]);

  const handleDataChanged = useCallback(() => {
    setRefreshTrigger((v) => v + 1);
  }, []);

  const offlineSync = useOfflineSync(Boolean(me), () => {
    handleDataChanged();
    showToast('Offline sales synced successfully.', 'success');
  });

  const navigate = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMoreOpen(false);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8F9] text-sm text-slate-600">
        Loading Smart Canteen...
      </div>
    );
  }

  if (!firebaseUser) return <SignInScreen />;

  if (loadingMe && !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8F9] text-sm text-slate-600">
        Opening your canteen ledger...
      </div>
    );
  }

  if (meError && !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8F9] p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
          <h1 className="font-display text-lg font-semibold text-slate-900">Could not open workspace</h1>
          <p className="mt-2 text-sm text-slate-600">{meError}</p>
          <div className="mt-5 flex justify-center gap-3">
            <button type="button" onClick={() => void loadMe()} className="min-h-[42px] rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white hover:bg-[#146C43]">
              Retry
            </button>
            <button type="button" onClick={() => void logOut()} className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700">
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!me) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(me.user.role));
  const currentNav = visibleNav.find((n) => n.id === activeTab) ?? visibleNav[0];
  const currentTabId = currentNav.id;
  const mobilePrimary = visibleNav.filter((n) => n.primaryMobile);
  const mobileOverflow = visibleNav.filter((n) => !n.primaryMobile);
  const overflowActive = mobileOverflow.some((n) => n.id === currentTabId);

  return (
    <div className="min-h-screen bg-[#F7F8F9] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="border-b border-slate-200 px-5 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Smart Canteen
          </span>
          <p className="mt-0.5 truncate text-xs text-slate-500">{me.business.name}</p>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3" aria-label="Main navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = currentTabId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex min-h-[40px] w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0F5132] text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">
              {me.user.displayName || me.user.email}
            </p>
            <p className="truncate text-xs text-slate-500">
              {me.user.role} · {me.user.email}
            </p>
          </div>
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void logOut()}
            className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Area */}
      <div className="flex min-h-screen flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:h-16">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="truncate font-display text-base font-semibold text-slate-900 sm:text-lg">
              {currentNav.label}
            </h1>
            <span className="hidden text-xs text-slate-400 sm:inline">·</span>
            <span className="hidden truncate text-xs text-slate-500 sm:inline">
              {me.business.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {offlineSync.status !== 'online' && (
              <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
                {offlineSync.status === 'offline' && (
                  <span className="inline-flex items-center gap-1 text-amber-800">
                    <WifiOff className="h-3.5 w-3.5" />
                    Offline{offlineSync.pendingCount > 0 ? ` (${offlineSync.pendingCount})` : ''}
                  </span>
                )}
                {offlineSync.status === 'syncing' && (
                  <span className="inline-flex items-center gap-1 text-[#0F5132]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Syncing...
                  </span>
                )}
                {offlineSync.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => void offlineSync.syncNow()}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900 hover:bg-amber-100"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Sync ({offlineSync.pendingCount})
                  </button>
                )}
                {offlineSync.status === 'failed' && (
                  <button
                    type="button"
                    onClick={() => void offlineSync.syncNow()}
                    className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 py-1 text-red-900 hover:bg-red-100"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry Sync ({offlineSync.failedCount})
                  </button>
                )}
                {offlineSync.status === 'completed' && (
                  <span className="text-[#166534]">Synced</span>
                )}
              </div>
            )}
            {currentTabId !== 'daily-sales' && (
              <button
                type="button"
                onClick={() => navigate('daily-sales')}
                className="min-h-[36px] rounded-lg bg-[#0F5132] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#146C43] whitespace-nowrap shrink-0"
              >
                Daily Sales
              </button>
            )}
            <button
              type="button"
              onClick={() => void logOut()}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 sm:px-6 lg:py-6 lg:pb-10">
          {currentTabId === 'dashboard' && (
            <DashboardView
              onNavigate={(tab) => navigate(tab)}
              refreshTrigger={refreshTrigger}
            />
          )}
          {currentTabId === 'daily-sales' && (
            <DailySalesView
              role={me.user.role}
              onChanged={handleDataChanged}
              onQueuedOffline={() => void offlineSync.refreshQueue()}
              onGoToItems={() => navigate('items')}
              onToast={showToast}
            />
          )}
          {currentTabId === 'items' && (
            <FoodItemsView
              role={me.user.role}
              lowStockDefault={me.business.lowStockDefault}
              onChanged={handleDataChanged}
              onToast={showToast}
            />
          )}
          {currentTabId === 'groceries' && (
            <GroceriesView onChanged={handleDataChanged} onToast={showToast} />
          )}
          {currentTabId === 'recipes' && (
            <RecipesView
              onChanged={handleDataChanged}
              onGoToGroceries={() => navigate('groceries')}
              onToast={showToast}
            />
          )}
          {currentTabId === 'cylinders' && (
            <CylindersView onChanged={handleDataChanged} onToast={showToast} />
          )}
          {currentTabId === 'expenses' && (
            <ExpensesView onChanged={handleDataChanged} onToast={showToast} />
          )}
          {currentTabId === 'profit' && <ProfitAnalysisView />}
          {currentTabId === 'suggestions' && <SmartSuggestionsView />}
          {currentTabId === 'reports' && (
            <ReportsView businessName={me.business.name} onToast={showToast} />
          )}
          {currentTabId === 'sheets' && <GoogleSheetsView onToast={showToast} />}
          {currentTabId === 'backup' && (
            <BackupView onRestored={handleDataChanged} onToast={showToast} />
          )}
          {currentTabId === 'audit' && <AuditLogView onToast={showToast} />}
          {currentTabId === 'settings' && (
            <SettingsView
              me={me}
              onUpdated={() => void loadMe()}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (60px height) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 flex h-[60px] items-stretch border-t border-slate-200 bg-white/95 backdrop-blur-sm lg:hidden"
        aria-label="Mobile navigation"
      >
        {mobilePrimary.map((item) => {
          const Icon = item.icon;
          const active = currentTabId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active ? 'text-[#0F5132]' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            overflowActive ? 'text-[#0F5132]' : 'text-slate-500'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Bottom Sheet */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-950/40 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMoreOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full rounded-t-2xl border-t border-slate-200 bg-white p-5 pb-8 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">More Sections</h2>
                <p className="text-xs text-slate-500">{me.business.name} · {me.user.role}</p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {mobileOverflow.map((item) => {
                const Icon = item.icon;
                const active = currentTabId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3.5 text-sm font-medium transition-colors ${
                      active
                        ? 'border-[#0F5132] bg-[#0F5132] text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-4 py-2.5 text-sm font-medium shadow-lg lg:bottom-6 ${
            toast.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-[#0F5132] text-white'
          }`}
          role="status"
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
