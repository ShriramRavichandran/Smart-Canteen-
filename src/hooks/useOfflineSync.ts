import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import {
  getLastSyncedAt,
  listPendingSales,
  markPendingSaleFailed,
  removePendingSale,
  setLastSyncedAt,
  type PendingSaleRecord,
} from '../lib/offline-db.ts';

export type SyncStatus =
  | 'online'
  | 'offline'
  | 'syncing'
  | 'pending'
  | 'failed'
  | 'completed';

export function useOfflineSync(enabled: boolean, onSynced?: () => void) {
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pendingSales, setPendingSales] = useState<PendingSaleRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [lastSyncedAt, setLastSynced] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      const [rows, syncedIso] = await Promise.all([listPendingSales(), getLastSyncedAt()]);
      setPendingSales(rows);
      setLastSynced(syncedIso);
    } catch {
      // IndexedDB unavailable in restricted browsing modes
    }
  }, []);

  const syncNow = useCallback(async (): Promise<{ synced: number; failed: number }> => {
    if (!enabled || syncingRef.current || !navigator.onLine) {
      return { synced: 0, failed: 0 };
    }

    const queue = await listPendingSales();
    if (queue.length === 0) {
      return { synced: 0, failed: 0 };
    }

    syncingRef.current = true;
    setIsSyncing(true);
    setJustCompleted(false);

    let synced = 0;
    let failed = 0;

    try {
      const payload = {
        sales: queue.map((s) => ({
          clientUuid: s.clientUuid,
          saleDate: s.saleDate,
          entryType: s.entryType,
          status: s.status,
          shiftLabel: s.shiftLabel,
          notes: s.notes,
          items: s.items.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            ...(typeof i.unitPrice === 'number' ? { unitPrice: i.unitPrice } : {}),
          })),
        })),
      };

      const res = await authFetch('/api/sync/sales', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const msg = (data as { error?: string }).error || `Server returned ${res.status}`;
        for (const item of queue) {
          await markPendingSaleFailed(item.clientUuid, msg);
        }
        failed = queue.length;
      } else {
        const data = (await res.json()) as {
          results: Array<{ clientUuid: string; ok: boolean; error?: string }>;
        };
        for (const result of data.results) {
          if (result.ok) {
            // Only remove pending record after explicit server confirmation
            await removePendingSale(result.clientUuid);
            synced += 1;
          } else {
            await markPendingSaleFailed(result.clientUuid, result.error || 'Sync rejected by server.');
            failed += 1;
          }
        }
      }

      if (synced > 0) {
        const nowIso = new Date().toISOString();
        await setLastSyncedAt(nowIso);
        setLastSynced(nowIso);
        setJustCompleted(true);
        window.setTimeout(() => setJustCompleted(false), 4500);
        onSynced?.();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error while syncing.';
      for (const item of queue) {
        await markPendingSaleFailed(item.clientUuid, msg);
      }
      failed = queue.length;
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
      await refreshQueue();
    }

    return { synced, failed };
  }, [enabled, onSynced, refreshQueue]);

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (enabled) void syncNow();
    };
    const handleOffline = () => setIsOnline(false);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && enabled) {
        void syncNow();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, syncNow]);

  const failedCount = pendingSales.filter((s) => s.syncState === 'failed').length;
  const pendingCount = pendingSales.length;

  let status: SyncStatus = 'online';
  if (!isOnline) status = 'offline';
  else if (isSyncing) status = 'syncing';
  else if (failedCount > 0) status = 'failed';
  else if (pendingCount > 0) status = 'pending';
  else if (justCompleted) status = 'completed';

  return {
    isOnline,
    status,
    pendingSales,
    pendingCount,
    failedCount,
    isSyncing,
    lastSyncedAt,
    refreshQueue,
    syncNow,
  };
}
